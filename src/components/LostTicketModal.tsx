import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Printer,
  QrCode,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { ShiftRecord, VehicleType } from '../types/domain';

export interface LostTicketSubmitPayload {
  plateNumber: string;
  ownerNote: string;
  vehicleTypeId: number;
  paymentMethod: 'CASH' | 'QRIS';
  applyFine: boolean;
  printReceipt: boolean;
}

interface LostTicketModalProps {
  isOpen: boolean;
  vehicles: VehicleType[];
  lostTicketFine: number;
  activeShift: ShiftRecord | null;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: LostTicketSubmitPayload) => Promise<void>;
}

function formatRupiah(amount: number): string {
  return `Rp ${Math.max(0, Math.round(amount)).toLocaleString('id-ID')}`;
}

function isTextEntryElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }
  if (target instanceof HTMLInputElement) {
    return target.type !== 'checkbox' && target.type !== 'radio' && target.type !== 'button';
  }
  return false;
}

export const LostTicketModal: React.FC<LostTicketModalProps> = ({
  isOpen,
  vehicles,
  lostTicketFine,
  activeShift,
  isSubmitting,
  onClose,
  onSubmit,
}) => {
  const activeVehicles = useMemo(() => {
    const activeOnly = vehicles.filter((v) => v.is_active === 1);
    const list = activeOnly.length > 0 ? activeOnly : vehicles;
    return [...list].sort((a, b) => a.shortcut_key.localeCompare(b.shortcut_key));
  }, [vehicles]);

  const normalizedFine = useMemo(() => {
    if (!Number.isFinite(lostTicketFine) || lostTicketFine <= 0) {
      return 0;
    }
    return Math.trunc(lostTicketFine);
  }, [lostTicketFine]);

  const [plateNumber, setPlateNumber] = useState<string>('');
  const [ownerNote, setOwnerNote] = useState<string>('');
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(
    activeVehicles[0]?.id ?? null
  );
  const [applyFine, setApplyFine] = useState<boolean>(normalizedFine > 0);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'QRIS'>('CASH');
  const [printReceipt, setPrintReceipt] = useState<boolean>(true);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setPlateNumber('');
    setOwnerNote('');
    setSelectedVehicleId(activeVehicles[0]?.id ?? null);
    setApplyFine(normalizedFine > 0);
    setPaymentMethod('CASH');
    setPrintReceipt(true);
    setValidationError(null);
  }, [activeVehicles, isOpen, normalizedFine]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (!isSubmitting) {
          event.preventDefault();
          onClose();
        }
        return;
      }

      if (isTextEntryElement(event.target)) {
        return;
      }

      if (event.key === '1' || event.key === '2' || event.key === '3' || event.key === '4') {
        const byShortcut = activeVehicles.find(
          (v) => v.shortcut_key.trim() === event.key
        );
        const byIndex = activeVehicles[Number.parseInt(event.key, 10) - 1];
        const targetVehicle = byShortcut ?? byIndex;
        if (targetVehicle) {
          event.preventDefault();
          setSelectedVehicleId(targetVehicle.id);
          setValidationError(null);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeVehicles, isOpen, isSubmitting, onClose]);

  if (!isOpen) {
    return null;
  }

  const hasActiveShift = activeShift !== null && activeShift.status === 'OPEN';
  const selectedVehicle =
    activeVehicles.find((v) => v.id === selectedVehicleId) ?? activeVehicles[0] ?? null;

  const baseRate = selectedVehicle ? selectedVehicle.flat_rate : 0;
  const fineAmount = applyFine ? normalizedFine : 0;
  const totalAmount = baseRate + fineAmount;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }
    if (!hasActiveShift) {
      setValidationError(
        'Shift kasir belum aktif. Buka shift terlebih dahulu sebelum memproses karcis hilang.'
      );
      return;
    }

    const cleanPlate = plateNumber.trim().toUpperCase();
    if (cleanPlate.length < 3 || cleanPlate.length > 20) {
      setValidationError('Plat nomor sesuai STNK wajib diisi (3–20 karakter).');
      return;
    }

    const cleanOwnerNote = ownerNote.trim();
    if (cleanOwnerNote.length < 3) {
      setValidationError(
        'Catatan identitas pemilik (Nama / No. HP / KTP-SIM) wajib diisi minimal 3 karakter.'
      );
      return;
    }

    if (!selectedVehicle) {
      setValidationError('Pilih jenis kendaraan terlebih dahulu.');
      return;
    }

    setValidationError(null);
    await onSubmit({
      plateNumber: cleanPlate,
      ownerNote: cleanOwnerNote,
      vehicleTypeId: selectedVehicle.id,
      paymentMethod,
      applyFine,
      printReceipt,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lost-ticket-modal-title"
    >
      <div className="w-full sm:max-w-lg bg-[#FFFFFF] border-t sm:border border-[#E2E8F0] rounded-t-2xl sm:rounded-xl shadow-2xl max-h-[92dvh] overflow-y-auto flex flex-col">
        {/* Header bernuansa Amber */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-amber-200 bg-amber-50 flex items-center justify-between gap-3 sticky top-0 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FFFFFF] border border-amber-300 flex items-center justify-center text-[#B45309] shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="lost-ticket-modal-title"
                className="font-headline text-base font-bold text-[#78350F] truncate"
              >
                Proses Karcis Hilang
              </h3>
              <p className="text-xs text-[#92400E] truncate">
                Verifikasi STNK &amp; tercatat otomatis di Log Audit
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup modal karcis hilang"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[#92400E] hover:bg-amber-100/80 disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-4 sm:p-5 space-y-4">
          {/* Banner Pengingat SOP */}
          <div className="p-3 rounded-lg border border-amber-300 bg-amber-50/90 text-xs sm:text-sm font-semibold text-[#92400E] flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
            <span>
              Wajib periksa STNK asli &amp; KTP/SIM pengemudi sebelum memproses karcis hilang.
            </span>
          </div>

          {!hasActiveShift && (
            <div className="p-3 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] text-xs font-semibold text-[#991B1B]">
              Shift belum dibuka. Buka shift aktif di Pos / Manajemen Shift terlebih dahulu.
            </div>
          )}

          {/* Input Wajib: Plat Nomor & Catatan Identitas */}
          <div className="space-y-3">
            <div>
              <label
                htmlFor="lost-ticket-plate"
                className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1.5"
              >
                Plat Nomor (sesuai STNK) <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="lost-ticket-plate"
                type="text"
                autoComplete="off"
                maxLength={20}
                value={plateNumber}
                onChange={(e) => {
                  setPlateNumber(e.target.value.toUpperCase());
                  setValidationError(null);
                }}
                placeholder="Contoh: B 1234 XYZ"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] font-mono-tabular text-sm font-bold uppercase text-[#0F172A] placeholder:normal-case placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
            </div>

            <div>
              <label
                htmlFor="lost-ticket-owner-note"
                className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1.5"
              >
                Catatan Identitas (Nama / No. HP / KTP-SIM){' '}
                <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="lost-ticket-owner-note"
                type="text"
                maxLength={140}
                value={ownerNote}
                onChange={(e) => {
                  setOwnerNote(e.target.value);
                  setValidationError(null);
                }}
                placeholder="Contoh: Budi Santoso - 0812xxxx (KTP verified)"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
            </div>
          </div>

          {/* Pilihan Jenis Kendaraan (grid-cols-2 + shortcut 1-4) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
                Jenis Kendaraan <span className="text-[#DC2626]">*</span>
              </span>
              <span className="text-[11px] font-medium text-[#64748B]">
                Tekan 1–4 atau ketuk
              </span>
            </div>

            {activeVehicles.length === 0 ? (
              <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#475569]">
                Data jenis kendaraan belum tersedia.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {activeVehicles.map((vehicle) => {
                  const isSelected = selectedVehicle?.id === vehicle.id;
                  return (
                    <button
                      key={vehicle.id}
                      type="button"
                      onClick={() => {
                        setSelectedVehicleId(vehicle.id);
                        setValidationError(null);
                      }}
                      className={`min-h-[56px] p-3 rounded-lg border text-left transition-colors min-w-0 ${
                        isSelected
                          ? 'border-[#D97706] bg-amber-50 ring-1 ring-[#D97706]'
                          : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded border border-[#CBD5E1] bg-[#FFFFFF] font-mono-tabular font-bold text-xs text-[#0F172A] shrink-0">
                          {vehicle.shortcut_key}
                        </span>
                        <span className="font-mono-tabular text-xs font-bold text-[#0F172A] truncate">
                          {formatRupiah(vehicle.flat_rate)}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[#0F172A] mt-1.5 truncate">
                        {vehicle.name}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Ringkasan Tarif & Checkbox Denda */}
          <div className="p-3.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-2.5">
            <label className="flex items-center justify-between gap-3 cursor-pointer select-none min-h-[36px]">
              <span className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={applyFine}
                  onChange={(e) => setApplyFine(e.target.checked)}
                  className="w-4 h-4 rounded border-[#CBD5E1] text-[#D97706] focus:ring-[#D97706]"
                />
                <span>Kenakan Denda Karcis Hilang</span>
              </span>
              <span className="font-mono-tabular text-xs font-bold text-[#B45309] whitespace-nowrap">
                {formatRupiah(normalizedFine)}
              </span>
            </label>

            <div className="border-t border-[#E2E8F0] pt-2.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-[#475569]">
                <span>Tarif Flat ({selectedVehicle?.name ?? 'Belum dipilih'})</span>
                <span className="font-mono-tabular font-semibold text-[#0F172A]">
                  {formatRupiah(baseRate)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#475569]">
                <span>Denda Karcis Hilang</span>
                <span className="font-mono-tabular font-semibold text-[#B45309]">
                  {formatRupiah(fineAmount)}
                </span>
              </div>
              <div className="border-t border-dashed border-[#CBD5E1] pt-2 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#0F172A]">Total Tagihan</span>
                <span className="font-mono-tabular font-extrabold text-xl text-[#0F172A]">
                  {formatRupiah(totalAmount)}
                </span>
              </div>
            </div>
          </div>

          {/* Pilihan Metode Bayar: Tunai atau QRIS (Tanpa VIP) */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-wider text-[#475569]">
              Metode Pembayaran
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPaymentMethod('CASH')}
                className={`min-h-[48px] px-3 rounded-lg border text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                  paymentMethod === 'CASH'
                    ? 'border-[#16A34A] bg-[#F0FDF4] text-[#15803D] ring-1 ring-[#16A34A]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#F8FAFC]'
                }`}
              >
                <Banknote className="w-4 h-4 shrink-0" />
                <span>Tunai</span>
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('QRIS')}
                className={`min-h-[48px] px-3 rounded-lg border text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                  paymentMethod === 'QRIS'
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] ring-1 ring-[#2563EB]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#F8FAFC]'
                }`}
              >
                <QrCode className="w-4 h-4 shrink-0" />
                <span>QRIS</span>
              </button>
            </div>
          </div>

          {/* Checkbox Cetak Struk */}
          <label className="flex items-center gap-2.5 min-h-[40px] text-xs sm:text-sm font-medium text-[#0F172A] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={printReceipt}
              onChange={(e) => setPrintReceipt(e.target.checked)}
              className="w-4 h-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
            />
            <Printer className="w-4 h-4 text-[#475569] shrink-0" />
            <span>Cetak Struk Bukti Pembayaran Karcis Hilang</span>
          </label>

          {validationError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs font-medium text-[#DC2626] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Footer Aksi */}
          <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-sm font-semibold text-[#475569] disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !hasActiveShift || !selectedVehicle}
              className="w-full sm:flex-1 min-h-[44px] px-4 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                {isSubmitting
                  ? 'Memproses Karcis Hilang...'
                  : printReceipt
                    ? 'Proses & Cetak Struk'
                    : 'Proses Karcis Hilang'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
