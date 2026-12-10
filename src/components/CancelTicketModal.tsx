import React, { useState } from 'react';
import { AlertTriangle, X, XCircle } from 'lucide-react';
import {
  CANCEL_REASON_OPTIONS,
  type CancelReasonCategory,
  type ParkingTransaction,
} from '../types/domain';

interface CancelTicketModalProps {
  transaction: ParkingTransaction;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (reasonCategory: CancelReasonCategory, reasonNotes: string) => Promise<void>;
}

export const CancelTicketModal: React.FC<CancelTicketModalProps> = ({
  transaction,
  isSubmitting,
  onClose,
  onConfirm,
}) => {
  const [reasonCategory, setReasonCategory] = useState<CancelReasonCategory | ''>('');
  const [reasonNotes, setReasonNotes] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const trimmedNotes = reasonNotes.trim();
  const isLainnyaInvalid = reasonCategory === 'Lainnya' && trimmedNotes.length < 5;
  const canSubmit = reasonCategory !== '' && !isLainnyaInvalid && !isSubmitting;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (reasonCategory === '') {
      setValidationError('Pilih alasan pembatalan karcis.');
      return;
    }
    if (reasonCategory === 'Lainnya' && trimmedNotes.length < 5) {
      setValidationError('Catatan alasan "Lainnya" wajib diisi minimal 5 karakter.');
      return;
    }
    setValidationError(null);
    await onConfirm(reasonCategory, trimmedNotes);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pembatalan Karcis Parkir"
    >
      <div className="w-full sm:max-w-md bg-[#FFFFFF] border-t sm:border border-[#E2E8F0] rounded-t-2xl sm:rounded-xl shadow-xl max-h-[90dvh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between sticky top-0 bg-[#FFFFFF]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/20 flex items-center justify-center text-[#DC2626]">
              <XCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-headline text-base font-bold text-[#0F172A]">
                Batalkan Karcis Parkir
              </h3>
              <p className="text-xs text-[#475569]">Tercatat permanen di Log Audit</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup modal pembatalan"
            className="p-2 rounded-lg text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#475569]">
              <span>No. Karcis</span>
              <span className="font-mono-tabular font-bold text-[#0F172A]">
                {transaction.ticket_number}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-[#475569]">
              <span>Plat Nomor</span>
              <span className="font-mono-tabular font-extrabold text-sm text-[#0F172A]">
                {transaction.plate_number || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-[#475569]">
              <span>Jenis Kendaraan</span>
              <span className="font-semibold text-[#0F172A]">
                {transaction.vehicle_name || 'Ditentukan di Keluar'}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#475569]">
              Alasan Pembatalan <span className="text-[#DC2626]">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {CANCEL_REASON_OPTIONS.map((option) => {
                const isSelected = reasonCategory === option;
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => {
                      setReasonCategory(option);
                      setValidationError(null);
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-lg border text-left text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]'
                        : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="cancel-reason-notes"
              className="block text-xs font-semibold uppercase tracking-wider text-[#475569]"
            >
              Catatan Tambahan{' '}
              {reasonCategory === 'Lainnya' ? (
                <span className="text-[#DC2626]">(Wajib min. 5 karakter)</span>
              ) : (
                <span className="font-normal text-[#64748B]">(Opsional)</span>
              )}
            </label>
            <textarea
              id="cancel-reason-notes"
              rows={3}
              value={reasonNotes}
              onChange={(e) => {
                setReasonNotes(e.target.value);
                setValidationError(null);
              }}
              placeholder={
                reasonCategory === 'Lainnya'
                  ? 'Jelaskan alasan pembatalan secara spesifik...'
                  : 'Contoh: Petugas salah ketik huruf plat...'
              }
              className="w-full px-3 py-2.5 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#DC2626]/30 focus:border-[#DC2626]"
            />
          </div>

          {validationError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs font-medium text-[#DC2626] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-sm font-semibold text-[#475569] transition-colors disabled:opacity-50"
            >
              Kembali
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full sm:flex-1 min-h-[44px] px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
            >
              <XCircle className="w-4 h-4" />
              <span>
                {isSubmitting ? 'Membatalkan...' : 'Konfirmasi Batalkan Karcis'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
