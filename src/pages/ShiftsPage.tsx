import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  MessageCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { offlineDb } from '../db/offlineDb';
import { api, ApiClientError } from '../lib/api';
import { loadPrinterConfig } from '../lib/printer';
import type { ShiftId, ShiftRecord, ShiftStatus, UserPublic } from '../types/domain';
import { isOvernightParked } from '../utils/parkingDuration';
import {
  buildShiftRecapText,
  copyRecapToClipboard,
  openWhatsAppRecap,
} from '../utils/whatsappShiftRecap';

interface ShiftsPageProps {
  user: UserPublic;
  onActiveShiftChange: (shift: ShiftRecord | null) => void;
  onQueueChanged?: () => Promise<void>;
  onOpenAuditLog?: (shiftId?: number) => void;
  onOpenPosOvernight?: () => void;
}

type StatusFilter = 'ALL' | 'CLOSED' | 'VERIFIED';

function formatRupiah(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('id-ID');
  return amount < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
}

function formatDateTimeWib(iso: string | null): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })}, ${date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  })} WIB`;
}

function resolvePlaceName(): string {
  return loadPrinterConfig().venueName.trim() || 'NOMOR-PARKIR';
}

function getStatusBadgeClass(status: ShiftStatus): string {
  switch (status) {
    case 'OPEN':
      return 'bg-[#EFF6FF] text-[#1E3A8A] border-[#2563EB]/30';
    case 'CLOSED':
      return 'bg-[#FEF3C7] text-[#78350F] border-[#D97706]/40';
    case 'VERIFIED':
      return 'bg-[#DCFCE7] text-[#14532D] border-[#16A34A]/40';
  }
}

export const ShiftsPage: React.FC<ShiftsPageProps> = ({
  user,
  onActiveShiftChange,
  onQueueChanged,
  onOpenAuditLog,
  onOpenPosOvernight,
}) => {
  const canVerify = user.role === 'ADMIN' || user.role === 'PENGAWAS';

  const [activeShift, setActiveShift] = useState<ShiftRecord | null>(null);
  const [shifts, setShifts] = useState<ShiftRecord[]>([]);
  const [overnightCount, setOvernightCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Buka Shift Form
  const [openingCashInput, setOpeningCashInput] = useState<string>('100000');
  const [isOpeningShift, setIsOpeningShift] = useState<boolean>(false);

  // Tutup Shift & Rekonsiliasi Form
  const [isClosePanelOpen, setIsClosePanelOpen] = useState<boolean>(false);
  const [actualCashInput, setActualCashInput] = useState<string>('');
  const [closeNotes, setCloseNotes] = useState<string>('');
  const [isClosingShift, setIsClosingShift] = useState<boolean>(false);

  // Filter Riwayat
  const [dateFilter, setDateFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [verifyingId, setVerifyingId] = useState<ShiftId | null>(null);
  const [lastVerifiedShift, setLastVerifiedShift] = useState<ShiftRecord | null>(null);
  const [copyToastMessage, setCopyToastMessage] = useState<string | null>(null);
  const [copiedShiftId, setCopiedShiftId] = useState<ShiftId | null>(null);

  const loadFromLocalShiftCache = useCallback(async (): Promise<void> => {
    const cached = await offlineDb.local_active_shift.get('current');
    if (cached && cached.shift.user_id === user.id) {
      setActiveShift(cached.shift);
      onActiveShiftChange(cached.shift);
      const expectedCashStr = String(cached.shift.expected_cash);
      setActualCashInput((prev) => (prev === '' ? expectedCashStr : prev));
    } else {
      setActiveShift(null);
      onActiveShiftChange(null);
    }
  }, [user.id, onActiveShiftChange]);

  const loadShifts = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      if (!navigator.onLine) {
        await loadFromLocalShiftCache();
        return;
      }

      const data = await api.shifts.list({
        ...(dateFilter ? { date: dateFilter } : {}),
        ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
      });
      setActiveShift(data.activeShift);
      setShifts(data.shifts);
      onActiveShiftChange(data.activeShift);
      if (data.activeShift) {
        await offlineDb.local_active_shift.put({ key: 'current', shift: data.activeShift });
        const expectedCashStr = String(data.activeShift.expected_cash);
        setActualCashInput((prev) => (prev === '' ? expectedCashStr : prev));
      } else {
        const pendingShiftOpen = await offlineDb.sync_queue
          .where('operation')
          .equals('SHIFT_OPEN')
          .count();
        if (pendingShiftOpen === 0) {
          await offlineDb.local_active_shift.delete('current');
        } else {
          await loadFromLocalShiftCache();
        }
      }
    } catch (err) {
      if (!(err instanceof ApiClientError)) {
        await loadFromLocalShiftCache();
      } else {
        setErrorMessage(err.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, [dateFilter, statusFilter, onActiveShiftChange, loadFromLocalShiftCache]);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  useEffect(() => {
    if (!canVerify) {
      setOvernightCount(0);
      return;
    }

    let isMounted = true;
    const loadOvernightCountOnce = async (): Promise<void> => {
      try {
        const parked = navigator.onLine
          ? (await api.parking.active()).transactions
          : await offlineDb.local_parked.toArray();
        if (!isMounted) return;
        const count = parked.filter((tx) => isOvernightParked(tx.entry_time)).length;
        setOvernightCount(count);
      } catch {
        try {
          const cached = await offlineDb.local_parked.toArray();
          if (!isMounted) return;
          setOvernightCount(cached.filter((tx) => isOvernightParked(tx.entry_time)).length);
        } catch {
          if (isMounted) setOvernightCount(0);
        }
      }
    };

    void loadOvernightCountOnce();
    return () => {
      isMounted = false;
    };
  }, [canVerify]);

  useEffect(() => {
    if (!copyToastMessage) return;
    const timerId = window.setTimeout(() => {
      setCopyToastMessage(null);
    }, 3000);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [copyToastMessage]);

  useEffect(() => {
    if (copiedShiftId === null) return;
    const timerId = window.setTimeout(() => {
      setCopiedShiftId(null);
    }, 2500);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [copiedShiftId]);

  const handleOpenShift = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setLastVerifiedShift(null);

    const openingCash = Number.parseInt(openingCashInput, 10);
    if (!Number.isFinite(openingCash) || openingCash < 0) {
      setErrorMessage('Saldo kas awal harus berupa angka >= 0.');
      return;
    }

    const openShiftOffline = async (): Promise<void> => {
      const offlineShiftId = crypto.randomUUID();
      const openedAt = new Date().toISOString();
      const offlineShift: ShiftRecord = {
        id: offlineShiftId,
        user_id: user.id,
        user_full_name: user.full_name,
        opened_at: openedAt,
        closed_at: null,
        opening_cash: openingCash,
        expected_cash: openingCash,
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
          opening_cash: openingCash,
          opened_at: openedAt,
        },
        createdAt: openedAt,
      });
      await onQueueChanged?.();

      setActiveShift(offlineShift);
      onActiveShiftChange(offlineShift);
      setActualCashInput(String(openingCash));
      setSuccessMessage(
        'Mode Offline: Shift baru berhasil dibuka secara lokal dan masuk antrean sync.'
      );
    };

    setIsOpeningShift(true);
    try {
      if (!navigator.onLine) {
        await openShiftOffline();
        return;
      }

      const { shift } = await api.shifts.open({ opening_cash: openingCash });
      await offlineDb.local_active_shift.put({ key: 'current', shift });
      setActiveShift(shift);
      onActiveShiftChange(shift);
      setActualCashInput(String(shift.expected_cash));
      setSuccessMessage('Shift baru berhasil dibuka. Pos parkir siap digunakan.');
      await loadShifts();
    } catch (err) {
      if (!(err instanceof ApiClientError)) {
        await openShiftOffline();
      } else if (err.status === 409 && err.activeShift) {
        const existingShift = err.activeShift;
        await offlineDb.local_active_shift.put({ key: 'current', shift: existingShift });
        setActiveShift(existingShift);
        onActiveShiftChange(existingShift);
        setActualCashInput(String(existingShift.expected_cash));
        setSuccessMessage('Shift OPEN yang sudah aktif pada akun ini berhasil dimuat.');
      } else {
        setErrorMessage(err.message);
      }
    } finally {
      setIsOpeningShift(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!activeShift) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setLastVerifiedShift(null);

    if (typeof activeShift.id === 'string') {
      setErrorMessage(
        'Shift ini dibuka saat offline. Hubungkan internet agar shift tersinkronisasi terlebih dahulu sebelum menutup shift.'
      );
      return;
    }

    const actualCash = Number.parseInt(actualCashInput, 10);
    if (!Number.isFinite(actualCash) || actualCash < 0) {
      setErrorMessage('Uang tunai fisik di laci harus berupa angka >= 0.');
      return;
    }

    setIsClosingShift(true);
    try {
      await api.shifts.close(activeShift.id, {
        actual_cash: actualCash,
        ...(closeNotes.trim() ? { notes: closeNotes.trim() } : {}),
      });
      await offlineDb.local_active_shift.delete('current');
      setIsClosePanelOpen(false);
      setCloseNotes('');
      setActualCashInput('');
      setSuccessMessage('Shift berhasil ditutup dan menunggu verifikasi pengawas.');
      await loadShifts();
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Gagal menutup shift.');
    } finally {
      setIsClosingShift(false);
    }
  };

  const handleShareWhatsApp = (shift: ShiftRecord): void => {
    const recapText = buildShiftRecapText(shift, resolvePlaceName());
    openWhatsAppRecap(recapText);
  };

  const handleCopyShiftRecap = async (shift: ShiftRecord): Promise<void> => {
    const recapText = buildShiftRecapText(shift, resolvePlaceName());
    const copied = await copyRecapToClipboard(recapText);
    if (copied) {
      setCopiedShiftId(shift.id);
      setCopyToastMessage('Rekap shift berhasil disalin ke clipboard');
    } else {
      setErrorMessage('Gagal menyalin rekap shift ke clipboard.');
    }
  };

  const handleVerifyShift = async (shiftId: ShiftId): Promise<void> => {
    if (typeof shiftId !== 'number') return;
    const prevShift = shifts.find((item) => item.id === shiftId);
    setErrorMessage(null);
    setSuccessMessage(null);
    setLastVerifiedShift(null);
    setVerifyingId(shiftId);
    try {
      const { shift: verifiedShift } = await api.shifts.verify(shiftId);
      const mergedVerifiedShift: ShiftRecord = {
        ...verifiedShift,
        cancelled_count: verifiedShift.cancelled_count ?? prevShift?.cancelled_count ?? 0,
        pending_review_count:
          verifiedShift.pending_review_count ?? prevShift?.pending_review_count ?? 0,
      };
      setLastVerifiedShift(mergedVerifiedShift);
      setSuccessMessage(`Shift #${shiftId} berhasil diverifikasi.`);
      await loadShifts();
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Gagal memverifikasi shift.');
    } finally {
      setVerifyingId(null);
    }
  };

  const parsedActualCash = Number.parseInt(actualCashInput, 10);
  const variance =
    activeShift && Number.isFinite(parsedActualCash)
      ? parsedActualCash - activeShift.expected_cash
      : 0;

  return (
    <div className="max-w-7xl space-y-6">
      {errorMessage && (
        <div
          role="alert"
          className="p-4 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] text-sm font-semibold text-[#991B1B] flex items-center gap-2.5"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 text-[#DC2626]" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="p-4 rounded-lg border border-[#16A34A]/40 bg-[#DCFCE7] text-sm font-semibold text-[#14532D] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-5 h-5 shrink-0 text-[#16A34A]" />
            <span>{successMessage}</span>
          </div>

          {canVerify && lastVerifiedShift && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => handleShareWhatsApp(lastVerifiedShift)}
                className="flex-1 sm:flex-initial min-h-[40px] px-3.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Bagikan Rekap ke WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyShiftRecap(lastVerifiedShift)}
                className="min-h-[40px] px-3 rounded-lg border border-[#16A34A]/40 bg-white hover:bg-[#F0FDF4] text-[#14532D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                {copiedShiftId === lastVerifiedShift.id ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Salin Teks</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSuccessMessage(null);
                  setLastVerifiedShift(null);
                }}
                aria-label="Tutup notifikasi verifikasi"
                className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-[#BBF7D0]/60 text-[#14532D] inline-flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {copyToastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 left-4 sm:left-auto sm:max-w-sm z-40 px-4 py-3 rounded-lg bg-[#0F172A] text-white text-xs font-semibold shadow-lg flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#4ADE80]" />
            <span className="truncate">{copyToastMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setCopyToastMessage(null)}
            aria-label="Tutup notifikasi salin"
            className="text-[#94A3B8] hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {canVerify && overnightCount > 0 && (
        <div
          role="status"
          className="p-4 rounded-lg border border-[#D97706]/50 bg-[#FEF3C7] text-[#78350F] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-2.5 text-sm font-semibold min-w-0">
            <AlertTriangle className="w-5 h-5 shrink-0 text-[#D97706] mt-0.5 sm:mt-0" />
            <span>
              Terdapat <span className="font-mono-tabular font-bold">{overnightCount}</span>{' '}
              kendaraan berstatus PARKED lebih dari 24 jam. Periksa di Pos Parkir untuk memastikan
              tidak ada karcis yang lupa diproses keluar.
            </span>
          </div>
          {onOpenPosOvernight && (
            <button
              type="button"
              onClick={onOpenPosOvernight}
              className="min-h-[40px] px-3.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold shrink-0 transition-colors"
            >
              Periksa Menginap (&gt;24 Jam) &rarr;
            </button>
          )}
        </div>
      )}

      {/* Bagian Atas: Status Shift Aktif ATAU Form Buka Shift */}
      {activeShift ? (
        <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-6 py-5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-headline text-lg font-bold text-[#0F172A]">
                  Status Shift Aktif
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  Ringkasan penerimaan kas pos parkir yang sedang berjalan
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setActualCashInput(String(activeShift.expected_cash));
                setIsClosePanelOpen((prev) => !prev);
              }}
              className="min-h-[44px] px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Lock className="w-4 h-4" />
              <span>Tutup Shift &amp; Setor Kas</span>
            </button>
          </div>

          <div className="p-4 sm:p-6 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
              <p className="text-xs font-semibold text-[#475569]">Petugas Aktif</p>
              <p className="text-sm font-bold text-[#0F172A] mt-1">{activeShift.user_full_name}</p>
            </div>
            <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
              <p className="text-xs font-semibold text-[#475569]">Waktu Buka Shift</p>
              <p className="text-xs font-mono-tabular font-semibold text-[#0F172A] mt-1.5">
                {formatDateTimeWib(activeShift.opened_at)}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
              <p className="text-xs font-semibold text-[#475569]">Saldo Kas Awal</p>
              <p className="text-base font-mono-tabular font-bold text-[#0F172A] mt-1">
                {formatRupiah(activeShift.opening_cash)}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-[#DCFCE7]/40 border border-[#16A34A]/30">
              <p className="text-xs font-semibold text-[#14532D]">Total Tunai Sistem</p>
              <p className="text-base font-mono-tabular font-bold text-[#14532D] mt-1">
                {formatRupiah(activeShift.expected_cash)}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/30">
              <p className="text-xs font-semibold text-[#1E3A8A]">Total QRIS Statis</p>
              <p className="text-base font-mono-tabular font-bold text-[#1E3A8A] mt-1">
                {formatRupiah(activeShift.expected_qris)}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-[#F3E8FF] border border-[#7C3AED]/30">
              <p className="text-xs font-semibold text-[#5B21B6]">Total Karcis VIP</p>
              <p className="text-base font-mono-tabular font-bold text-[#5B21B6] mt-1">
                {activeShift.vip_count} Karcis
              </p>
            </div>
          </div>
        </section>
      ) : (
        <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-6">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div>
              <h2 className="font-headline text-lg font-bold text-[#0F172A]">
                Buka Shift Operasional Baru
              </h2>
              <p className="text-sm text-[#475569] mt-1">
                Anda belum memiliki shift aktif (<span className="font-mono-tabular">OPEN</span>).
                Masukkan saldo uang kembalian awal di laci untuk mulai melayani pos parkir.
              </p>
            </div>

            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => void handleOpenShift(e)}
            >
              <div>
                <label
                  htmlFor="opening-cash"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  Saldo Kas Awal (Rp)
                </label>
                <input
                  id="opening-cash"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1000}
                  value={openingCashInput}
                  onChange={(e) => setOpeningCashInput(e.target.value)}
                  className="w-full sm:w-48 min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] font-mono-tabular text-base font-bold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <button
                type="submit"
                disabled={isOpeningShift}
                className="min-h-[44px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
              >
                <PlayCircle className="w-4 h-4" />
                <span>{isOpeningShift ? 'Membuka...' : 'Buka Shift'}</span>
              </button>
            </form>
          </div>
        </section>
      )}

      {/* Bagian Tengah: Panel Form Tutup Shift & Rekonsiliasi Kas */}
      {activeShift && (
        <section
          className={`bg-[#FFFFFF] border rounded-lg overflow-hidden transition-colors ${
            isClosePanelOpen ? 'border-[#2563EB] ring-2 ring-[#2563EB]/10' : 'border-[#E2E8F0]'
          }`}
        >
          <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
            <div>
              <h2 className="font-headline text-base font-bold text-[#0F172A]">
                Form Tutup Shift &amp; Rekonsiliasi Kas
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Hitung uang tunai fisik di laci dan bandingkan dengan catatan sistem sebelum setor.
              </p>
            </div>
            <span className="text-xs font-mono-tabular font-semibold text-[#475569]">
              {typeof activeShift.id === 'string' ? 'Shift Offline' : `Shift #${activeShift.id}`}
            </span>
          </div>

          <form className="p-6 space-y-5" onSubmit={(e) => void handleCloseShift(e)}>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              {/* Total Tunai Sistem */}
              <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <p className="text-xs font-semibold text-[#475569]">Total Tunai Sistem</p>
                <p className="text-2xl font-mono-tabular font-extrabold text-[#0F172A] mt-1">
                  {formatRupiah(activeShift.expected_cash)}
                </p>
                <p className="text-xs text-[#475569] mt-1">
                  Termasuk saldo kas awal {formatRupiah(activeShift.opening_cash)}
                </p>
              </div>

              {/* Input Uang Tunai Fisik */}
              <div>
                <label
                  htmlFor="actual-cash-input"
                  className="block text-sm font-semibold text-[#0F172A] mb-1.5"
                >
                  Uang Tunai Fisik di Laci (Rp)
                </label>
                <input
                  id="actual-cash-input"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={500}
                  value={actualCashInput}
                  onChange={(e) => setActualCashInput(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[48px] px-4 rounded-lg border border-[#E2E8F0] font-mono-tabular text-xl font-bold text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              {/* Indikator Otomatis Selisih Kas */}
              <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF]">
                <p className="text-xs font-semibold text-[#475569] mb-2">
                  Indikator Selisih Kas Otomatis
                </p>
                {variance === 0 ? (
                  <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-bold bg-[#DCFCE7] text-[#14532D] border border-[#16A34A]/40 font-mono-tabular">
                    Cocok Rp 0
                  </span>
                ) : variance < 0 ? (
                  <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-bold bg-[#FEE2E2] text-[#991B1B] border border-[#DC2626]/40 font-mono-tabular">
                    Kurang {formatRupiah(variance)}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-bold bg-[#FEF3C7] text-[#78350F] border border-[#D97706]/50 font-mono-tabular">
                    Lebih +{formatRupiah(variance).replace('Rp ', 'Rp ')}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
              <div className="lg:col-span-8">
                <label
                  htmlFor="close-shift-notes"
                  className="block text-sm font-semibold text-[#0F172A] mb-1.5"
                >
                  Catatan Shift (Opsional)
                </label>
                <input
                  id="close-shift-notes"
                  type="text"
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  placeholder="Contoh: Uang pas, tidak ada kendala karcis."
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="lg:col-span-4 flex justify-end">
                <button
                  type="submit"
                  disabled={isClosingShift}
                  className="w-full min-h-[48px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-headline font-bold text-sm transition-colors disabled:opacity-60"
                >
                  {isClosingShift ? 'Menutup Shift...' : 'Konfirmasi Tutup Shift'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Bagian Bawah: Tabel Riwayat & Verifikasi Shift */}
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-6 py-5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-headline text-lg font-bold text-[#0F172A]">
              Riwayat &amp; Verifikasi Shift
            </h2>
            <p className="text-sm text-[#475569] mt-0.5">
              Audit setoran tunai, QRIS statis, dan karcis VIP setiap shift petugas.
            </p>
          </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full md:w-auto">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void loadShifts()}
                title="Muat ulang data shift"
                aria-label="Muat ulang data shift"
                className="min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>

              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter tanggal shift"
                className="w-full sm:w-auto min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
              />

              <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 gap-1 overflow-x-auto max-w-full">
                {(
                  [
                    { id: 'ALL', label: 'Semua' },
                    { id: 'CLOSED', label: 'Menunggu Verifikasi' },
                    { id: 'VERIFIED', label: 'Terverifikasi' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`min-h-[36px] px-3 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                      statusFilter === tab.id
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Mobile Stacked Audit Cards (< md) */}
          <div className="md:hidden divide-y divide-[#E2E8F0]">
            {isLoading ? (
              <div className="p-6 text-center text-sm text-[#475569]">Memuat riwayat shift...</div>
            ) : shifts.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#475569]">
                Belum ada riwayat shift yang sesuai filter.
              </div>
            ) : (
              shifts.map((shift) => {
                const diff =
                  shift.actual_cash !== null ? shift.actual_cash - shift.expected_cash : null;
                return (
                  <div key={shift.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#0F172A]">{shift.user_full_name}</p>
                        <p className="text-xs font-mono-tabular text-[#475569] mt-0.5">
                          {formatDateTimeWib(shift.opened_at)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${getStatusBadgeClass(
                          shift.status
                        )}`}
                      >
                        {shift.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-[#F8FAFC] p-3 rounded-lg border border-[#E2E8F0]">
                      <div>
                        <span className="text-[#475569]">Tunai Sistem</span>
                        <p className="font-mono-tabular font-bold text-[#0F172A] mt-0.5">
                          {formatRupiah(shift.expected_cash)}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#475569]">Tunai Fisik</span>
                        <p className="font-mono-tabular font-bold text-[#0F172A] mt-0.5">
                          {shift.actual_cash !== null ? formatRupiah(shift.actual_cash) : '-'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#475569]">Selisih</span>
                        <p className="font-mono-tabular font-bold mt-0.5">
                          {diff === null ? (
                            <span className="text-[#475569]">-</span>
                          ) : diff === 0 ? (
                            <span className="text-[#16A34A]">Rp 0</span>
                          ) : diff < 0 ? (
                            <span className="text-[#DC2626]">{formatRupiah(diff)}</span>
                          ) : (
                            <span className="text-[#D97706]">+{formatRupiah(diff)}</span>
                          )}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#475569]">QRIS • VIP</span>
                        <p className="font-mono-tabular font-semibold text-[#0F172A] mt-0.5">
                          {formatRupiah(shift.expected_qris)} •{' '}
                          <span className="text-[#7C3AED]">{shift.vip_count}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full font-mono-tabular font-semibold border ${
                            (shift.cancelled_count ?? 0) > 0
                              ? 'bg-[#FEF2F2] text-[#DC2626] border-[#DC2626]/30'
                              : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                          }`}
                        >
                          {shift.cancelled_count ?? 0} Batal
                        </span>
                        {(shift.pending_review_count ?? 0) > 0 && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full font-mono-tabular font-semibold bg-[#FFFBEB] text-[#D97706] border border-[#D97706]/30">
                            {shift.pending_review_count} Perlu Review
                          </span>
                        )}
                      </div>
                      {canVerify && onOpenAuditLog && typeof shift.id === 'number' && (
                        <button
                          type="button"
                          onClick={() => onOpenAuditLog(Number(shift.id))}
                          className="text-xs font-semibold text-[#2563EB] hover:underline"
                        >
                          Buka Log Audit
                        </button>
                      )}
                    </div>

                    {canVerify && shift.status === 'CLOSED' && (
                      <button
                        type="button"
                        disabled={verifyingId === shift.id}
                        onClick={() => void handleVerifyShift(shift.id)}
                        className="w-full min-h-[44px] px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>
                          {verifyingId === shift.id ? 'Memverifikasi...' : 'Verifikasi Shift'}
                        </span>
                      </button>
                    )}

                    {canVerify && shift.status === 'VERIFIED' && (
                      <div className="space-y-2 pt-1">
                        {shift.verified_by_name && (
                          <p className="text-xs text-[#475569]">
                            Terverifikasi oleh{' '}
                            <span className="font-semibold text-[#0F172A]">
                              {shift.verified_by_name}
                            </span>
                          </p>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleShareWhatsApp(shift)}
                            className="flex-1 min-h-[44px] px-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <MessageCircle className="w-4 h-4 shrink-0" />
                            <span>Rekap WA</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyShiftRecap(shift)}
                            aria-label="Salin Teks"
                            title="Salin Teks"
                            className="shrink-0 min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                          >
                            {copiedShiftId === shift.id ? (
                              <Check className="w-4 h-4 text-[#16A34A]" />
                            ) : (
                              <Copy className="w-4 h-4 text-[#475569]" />
                            )}
                            <span>Salin Teks</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold uppercase tracking-wider text-[#475569]">
                <th className="py-3.5 px-5">Tanggal &amp; Jam</th>
                <th className="py-3.5 px-5">Nama Petugas</th>
                <th className="py-3.5 px-5">Tunai Sistem</th>
                <th className="py-3.5 px-5">Tunai Fisik</th>
                <th className="py-3.5 px-5">Selisih</th>
                <th className="py-3.5 px-5">Total QRIS</th>
                <th className="py-3.5 px-5">Jumlah VIP</th>
                <th className="py-3.5 px-5">Audit Batal</th>
                <th className="py-3.5 px-5">Status</th>
                {canVerify && <th className="py-3.5 px-5 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={canVerify ? 10 : 9} className="py-8 px-6 text-center text-[#475569]">
                    Memuat riwayat shift...
                  </td>
                </tr>
              ) : shifts.length === 0 ? (
                <tr>
                  <td colSpan={canVerify ? 10 : 9} className="py-8 px-6 text-center text-[#475569]">
                    Belum ada riwayat shift yang sesuai filter.
                  </td>
                </tr>
              ) : (
                shifts.map((shift) => {
                  const diff =
                    shift.actual_cash !== null ? shift.actual_cash - shift.expected_cash : null;
                  return (
                    <tr key={shift.id} className="hover:bg-[#F8FAFC]/80 transition-colors">
                      <td className="py-3.5 px-5 font-mono-tabular text-xs text-[#0F172A] whitespace-nowrap">
                        {formatDateTimeWib(shift.opened_at)}
                      </td>
                      <td className="py-3.5 px-5 font-semibold text-[#0F172A]">
                        {shift.user_full_name}
                      </td>
                      <td className="py-3.5 px-5 font-mono-tabular font-semibold text-[#0F172A]">
                        {formatRupiah(shift.expected_cash)}
                      </td>
                      <td className="py-3.5 px-5 font-mono-tabular text-[#0F172A]">
                        {shift.actual_cash !== null ? formatRupiah(shift.actual_cash) : '-'}
                      </td>
                      <td className="py-3.5 px-5 font-mono-tabular font-bold">
                        {diff === null ? (
                          <span className="text-[#475569]">-</span>
                        ) : diff === 0 ? (
                          <span className="text-[#16A34A]">Rp 0</span>
                        ) : diff < 0 ? (
                          <span className="text-[#DC2626]">{formatRupiah(diff)}</span>
                        ) : (
                          <span className="text-[#D97706]">+{formatRupiah(diff)}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 font-mono-tabular text-[#0F172A]">
                        {formatRupiah(shift.expected_qris)}
                      </td>
                      <td className="py-3.5 px-5 font-mono-tabular text-[#7C3AED] font-semibold">
                        {shift.vip_count}
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-mono-tabular font-semibold border ${
                              (shift.cancelled_count ?? 0) > 0
                                ? 'bg-[#FEF2F2] text-[#DC2626] border-[#DC2626]/30'
                                : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                            }`}
                          >
                            {shift.cancelled_count ?? 0} Batal
                          </span>
                          {(shift.pending_review_count ?? 0) > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-mono-tabular font-semibold bg-[#FFFBEB] text-[#D97706] border border-[#D97706]/30">
                              {shift.pending_review_count} Review
                            </span>
                          )}
                          {canVerify && onOpenAuditLog && typeof shift.id === 'number' && (
                            <button
                              type="button"
                              onClick={() => onOpenAuditLog(Number(shift.id))}
                              className="text-xs font-semibold text-[#2563EB] hover:underline ml-1"
                            >
                              Audit
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${getStatusBadgeClass(
                            shift.status
                          )}`}
                        >
                          {shift.status}
                        </span>
                      </td>
                      {canVerify && (
                        <td className="py-3.5 px-5 text-right">
                          {shift.status === 'CLOSED' ? (
                            <button
                              type="button"
                              disabled={verifyingId === shift.id}
                              onClick={() => void handleVerifyShift(shift.id)}
                              className="min-h-[44px] px-3.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                            >
                              <ShieldCheck className="w-4 h-4" />
                              <span>
                                {verifyingId === shift.id ? 'Memverifikasi...' : 'Verifikasi'}
                              </span>
                            </button>
                          ) : shift.status === 'VERIFIED' ? (
                            <div className="flex flex-col items-end gap-1">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleShareWhatsApp(shift)}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                                >
                                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                                  <span>Rekap WA</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyShiftRecap(shift)}
                                  aria-label="Salin Teks"
                                  title="Salin Teks"
                                  className="min-h-[36px] px-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#334155] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                                >
                                  {copiedShiftId === shift.id ? (
                                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>Salin Teks</span>
                                </button>
                              </div>
                              {shift.verified_by_name && (
                                <span className="text-[11px] text-[#475569]">
                                  Oleh {shift.verified_by_name}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-[#475569]">
                              {shift.verified_by_name ? `Oleh ${shift.verified_by_name}` : '-'}
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
