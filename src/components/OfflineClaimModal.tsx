import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Crown,
  QrCode,
  Ticket,
  X,
} from 'lucide-react';
import type { PaymentMethod, ShiftRecord, VehicleType } from '../types/domain';

export const VIP_REASONS = ['Staf', 'Warga Lokal', 'Tamu Undangan'] as const;

const CASH_DENOMINATIONS = [10_000, 20_000, 50_000, 100_000] as const;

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

export interface CashTenderCalculatorProps {
  totalAmount: number;
  cashReceived: string;
  onCashReceivedChange: (value: string) => void;
  inputId?: string;
}

export const CashTenderCalculator: React.FC<CashTenderCalculatorProps> = ({
  totalAmount,
  cashReceived,
  onCashReceivedChange,
  inputId = 'cash-received-input',
}) => {
  const parsedCash = useMemo(() => {
    const trimmed = cashReceived.trim();
    if (!trimmed) return null;
    const num = Number.parseInt(trimmed, 10);
    return Number.isFinite(num) ? num : null;
  }, [cashReceived]);

  const changeAmount = parsedCash !== null ? parsedCash - totalAmount : null;

  return (
    <div className="p-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] space-y-3 min-w-0">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
            Pecahan Uang Cepat
          </span>
          {cashReceived && (
            <button
              type="button"
              onClick={() => onCashReceivedChange('')}
              className="text-xs font-semibold text-[#2563EB] hover:underline"
            >
              Reset Nominal
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onCashReceivedChange(String(Math.max(0, Math.round(totalAmount))))}
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-bold transition-colors ${
              parsedCash === Math.max(0, Math.round(totalAmount))
                ? 'border-[#16A34A] bg-[#DCFCE7] text-[#15803D]'
                : 'border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[#0F172A]'
            }`}
          >
            Uang Pas
          </button>

          {CASH_DENOMINATIONS.map((nominal) => {
            const isActive = parsedCash === nominal;
            return (
              <button
                key={nominal}
                type="button"
                onClick={() => onCashReceivedChange(String(nominal))}
                className={`min-h-[38px] px-2.5 rounded-lg border font-mono-tabular text-xs font-bold transition-colors ${
                  isActive
                    ? 'border-[#16A34A] bg-[#DCFCE7] text-[#15803D]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A]'
                }`}
              >
                {formatRupiah(nominal)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
        <div className="min-w-0">
          <label
            htmlFor={inputId}
            className="block text-xs font-semibold text-[#475569] mb-1"
          >
            Uang Diterima (Rp)
          </label>
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={cashReceived}
            onChange={(e) => {
              const digitsOnly = e.target.value.replace(/\D/g, '');
              onCashReceivedChange(digitsOnly);
            }}
            placeholder="Contoh: 20000"
            className="w-full min-h-[44px] px-3 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] font-mono-tabular text-base font-bold text-[#0F172A] placeholder:font-sans placeholder:font-normal placeholder:text-xs placeholder:text-[#94A3B8] focus:outline-none focus:border-[#16A34A] focus:bg-[#FFFFFF]"
          />
          {parsedCash !== null && (
            <p className="text-[11px] font-mono-tabular font-semibold text-[#475569] mt-1">
              Diterima: {formatRupiah(parsedCash)}
            </p>
          )}
        </div>

        <div
          className={`p-3 rounded-lg border flex flex-col justify-center min-w-0 ${
            changeAmount === null
              ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
              : changeAmount >= 0
                ? 'border-[#16A34A]/40 bg-[#F0FDF4] text-[#15803D]'
                : 'border-[#DC2626]/40 bg-[#FEF2F2] text-[#DC2626]'
          }`}
        >
          <span className="text-[11px] font-semibold uppercase tracking-wider">
            {changeAmount !== null && changeAmount < 0 ? 'Uang Masih Kurang' : 'Kembalian'}
          </span>
          <span className="font-mono font-bold text-2xl leading-tight mt-0.5 break-words">
            {changeAmount === null
              ? '—'
              : changeAmount >= 0
                ? formatRupiah(changeAmount)
                : `Kurang ${formatRupiah(Math.abs(changeAmount))}`}
          </span>
        </div>
      </div>
    </div>
  );
};

export interface QrisContrastCardProps {
  amount: number;
}

export const QrisContrastCard: React.FC<QrisContrastCardProps> = ({ amount }) => (
  <div className="p-4 rounded-xl bg-[#0F172A] text-white border-2 border-[#2563EB] shadow-sm space-y-2 min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#2563EB] text-white text-[11px] font-extrabold uppercase tracking-wider">
        <QrCode className="w-3.5 h-3.5 shrink-0" />
        <span>SIAP SCAN QRIS</span>
      </span>
      <span className="text-xs font-medium text-[#CBD5E1]">Nominal Tagihan</span>
    </div>
    <p className="font-mono font-extrabold text-2xl sm:text-3xl text-white tracking-tight break-words">
      {formatRupiah(amount)}
    </p>
    <p className="text-xs text-[#CBD5E1]">
      Pastikan nominal pembayaran pada bukti QRIS pengunjung sesuai sebelum menyelesaikan transaksi.
    </p>
  </div>
);

export interface OfflineClaimSubmitPayload {
  ticketNumber: string;
  vehicleTypeId: number;
  paymentMethod: PaymentMethod;
  vipReason?: string;
}

interface OfflineClaimModalProps {
  isOpen: boolean;
  ticketNumber: string;
  vehicles: VehicleType[];
  activeShift: ShiftRecord | null;
  isOnline: boolean;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (payload: OfflineClaimSubmitPayload) => Promise<void>;
}

export const OfflineClaimModal: React.FC<OfflineClaimModalProps> = ({
  isOpen,
  ticketNumber,
  vehicles,
  activeShift,
  isOnline,
  isSubmitting,
  errorMessage = null,
  onClose,
  onSubmit,
}) => {
  const activeVehicles = useMemo(() => {
    const activeOnly = vehicles.filter((v) => v.is_active === 1);
    const list = activeOnly.length > 0 ? activeOnly : vehicles;
    return [...list].sort((a, b) => a.shortcut_key.localeCompare(b.shortcut_key));
  }, [vehicles]);

  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [vipReason, setVipReason] = useState<string>('');
  const [cashReceived, setCashReceived] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setSelectedVehicleId(null);
    setPaymentMethod('CASH');
    setVipReason('');
    setCashReceived('');
    setValidationError(null);
  }, [isOpen, ticketNumber]);

  const hasActiveShift = activeShift !== null && activeShift.status === 'OPEN';
  const selectedVehicle =
    activeVehicles.find((v) => v.id === selectedVehicleId) ?? null;
  const computedTotal = selectedVehicle
    ? paymentMethod === 'VIP'
      ? 0
      : selectedVehicle.flat_rate
    : 0;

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

      if ((event.ctrlKey || event.altKey) && event.key === 'Enter') {
        if (
          !isSubmitting &&
          hasActiveShift &&
          selectedVehicle &&
          (paymentMethod !== 'VIP' || vipReason.length > 0)
        ) {
          event.preventDefault();
          void onSubmit({
            ticketNumber,
            vehicleTypeId: selectedVehicle.id,
            paymentMethod,
            ...(paymentMethod === 'VIP' ? { vipReason } : {}),
          });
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
  }, [
    activeVehicles,
    hasActiveShift,
    isOpen,
    isSubmitting,
    onClose,
    onSubmit,
    paymentMethod,
    selectedVehicle,
    ticketNumber,
    vipReason,
  ]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }
    if (!hasActiveShift) {
      setValidationError(
        'Shift kasir belum aktif. Buka shift terlebih dahulu sebelum memproses klaim karcis.'
      );
      return;
    }
    if (!selectedVehicle) {
      setValidationError('Pilih jenis kendaraan terlebih dahulu (shortcut 1–4).');
      return;
    }
    if (paymentMethod === 'VIP' && !vipReason) {
      setValidationError('Alasan Gratis / VIP wajib dipilih.');
      return;
    }

    setValidationError(null);
    await onSubmit({
      ticketNumber,
      vehicleTypeId: selectedVehicle.id,
      paymentMethod,
      ...(paymentMethod === 'VIP' ? { vipReason } : {}),
    });
  };

  const displayError = validationError ?? errorMessage;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-claim-modal-title"
    >
      <div className="w-full sm:max-w-lg bg-[#FFFFFF] border-t sm:border border-[#E2E8F0] rounded-t-2xl sm:rounded-xl shadow-2xl max-h-[92dvh] overflow-y-auto flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] bg-[#FFFFFF] flex items-center justify-between gap-2 sticky top-0 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/25 flex items-center justify-center text-[#2563EB] shrink-0">
              <Ticket className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="offline-claim-modal-title"
                className="font-headline text-base font-bold text-[#0F172A] truncate"
              >
                Proses Karcis Dispenser Manual
              </h3>
              <p className="text-xs text-[#475569] truncate">
                Klaim karcis dispenser yang belum tersinkron ke server
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup modal klaim dispenser offline"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-4 sm:p-5 space-y-4">
          {/* Nomor Karcis Read-Only Besar */}
          <div className="p-3.5 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                No. Karcis Dispenser
              </span>
              <span className="font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-widest text-[#0F172A]">
                {ticketNumber}
              </span>
            </div>

            <span
              className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                isOnline
                  ? 'bg-[#EFF6FF] border-[#2563EB]/30 text-[#1D4ED8]'
                  : 'bg-[#FEF3C7] border-[#D97706]/40 text-[#92400E]'
              }`}
            >
              {isOnline ? 'Klaim Online Langsung' : 'Mode Offline • Antrean Sync'}
            </span>
          </div>

          {!hasActiveShift && (
            <div className="p-3 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] text-xs font-semibold text-[#991B1B]">
              Shift kasir belum aktif. Buka shift di menu Manajemen Shift terlebih dahulu.
            </div>
          )}

          {/* Grid 2x2 Jenis Kendaraan [1]-[4] */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
                Pilih Jenis Kendaraan <span className="text-[#DC2626]">*</span>
              </span>
              <span className="text-[11px] font-medium text-[#64748B]">
                Tekan [1–4] atau ketuk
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
                      className={`min-h-[60px] p-3 rounded-lg border text-left transition-all min-w-0 ${
                        isSelected
                          ? 'border-2 border-[#2563EB] bg-[#EFF6FF]'
                          : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded border font-mono-tabular font-bold text-xs shrink-0 ${
                            isSelected
                              ? 'bg-[#2563EB] text-white border-[#2563EB]'
                              : 'bg-[#F8FAFC] text-[#0F172A] border-[#CBD5E1]'
                          }`}
                        >
                          [{vehicle.shortcut_key}]
                        </span>
                        <span className="font-mono-tabular text-xs font-bold text-[#2563EB] truncate">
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

          {/* Pilihan Metode Pembayaran */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
                Metode Pembayaran
              </span>
              {selectedVehicle && (
                <span className="text-xs font-semibold text-[#0F172A]">
                  Total:{' '}
                  <span className="font-mono-tabular font-extrabold text-sm">
                    {formatRupiah(computedTotal)}
                  </span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('CASH');
                  setValidationError(null);
                }}
                className={`min-h-[46px] px-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all min-w-0 ${
                  paymentMethod === 'CASH'
                    ? 'bg-[#16A34A] text-white border-2 border-[#16A34A]'
                    : 'bg-[#FFFFFF] text-[#0F172A] border border-[#E2E8F0] hover:bg-[#DCFCE7]/40'
                }`}
              >
                <Banknote className="w-4 h-4 shrink-0" />
                <span className="truncate">Tunai</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('QRIS');
                  setValidationError(null);
                }}
                className={`min-h-[46px] px-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all min-w-0 ${
                  paymentMethod === 'QRIS'
                    ? 'bg-[#2563EB] text-white border-2 border-[#2563EB]'
                    : 'bg-[#FFFFFF] text-[#0F172A] border border-[#E2E8F0] hover:bg-[#EFF6FF]'
                }`}
              >
                <QrCode className="w-4 h-4 shrink-0" />
                <span className="truncate">QRIS</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('VIP');
                  setValidationError(null);
                }}
                className={`min-h-[46px] px-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all min-w-0 ${
                  paymentMethod === 'VIP'
                    ? 'bg-[#7C3AED] text-white border-2 border-[#7C3AED]'
                    : 'bg-[#FFFFFF] text-[#0F172A] border border-[#E2E8F0] hover:bg-[#F3E8FF]/60'
                }`}
              >
                <Crown className="w-4 h-4 shrink-0" />
                <span className="truncate">VIP</span>
              </button>
            </div>
          </div>

          {/* Alasan VIP Wajib */}
          {paymentMethod === 'VIP' && (
            <div>
              <label
                htmlFor="offline-claim-vip-reason"
                className="block text-xs font-semibold text-[#5B21B6] mb-1.5"
              >
                Alasan Gratis / VIP (Wajib Dipilih)
              </label>
              <select
                id="offline-claim-vip-reason"
                value={vipReason}
                onChange={(e) => {
                  setVipReason(e.target.value);
                  setValidationError(null);
                }}
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#7C3AED]/50 bg-[#FFFFFF] text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#7C3AED]"
              >
                <option value="">-- Pilih Alasan --</option>
                {VIP_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Kalkulator Pecahan Uang Tunai */}
          {paymentMethod === 'CASH' && selectedVehicle && (
            <CashTenderCalculator
              totalAmount={computedTotal}
              cashReceived={cashReceived}
              onCashReceivedChange={setCashReceived}
              inputId="offline-claim-cash-received"
            />
          )}

          {/* Kartu QRIS Kontras Tinggi */}
          {paymentMethod === 'QRIS' && selectedVehicle && (
            <QrisContrastCard amount={computedTotal} />
          )}

          {displayError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs font-medium text-[#DC2626] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="min-w-0 break-words">{displayError}</span>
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
              disabled={
                isSubmitting ||
                !hasActiveShift ||
                !selectedVehicle ||
                (paymentMethod === 'VIP' && !vipReason)
              }
              className="w-full sm:flex-1 min-h-[46px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{isSubmitting ? 'Menyimpan Klaim...' : 'Selesaikan Klaim & Bayar'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
