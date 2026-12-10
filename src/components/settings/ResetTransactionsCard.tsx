import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Trash2, X } from 'lucide-react';
import { offlineDb } from '../../db/offlineDb';
import { api, ApiClientError } from '../../lib/api';
import type { ResetTransactionsResponse } from '../../types/domain';

interface ResetTransactionsCardProps {
  onTransactionsReset?: () => void;
}

const CONFIRM_PHRASE = 'RESET TRANSAKSI';

export const ResetTransactionsCard: React.FC<ResetTransactionsCardProps> = ({
  onTransactionsReset,
}) => {
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [confirmInput, setConfirmInput] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ResetTransactionsResponse | null>(null);

  const isPhraseValid = confirmInput.trim().toUpperCase() === CONFIRM_PHRASE;

  const openModal = (): void => {
    setConfirmInput('');
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const closeModal = (): void => {
    if (isSubmitting) return;
    setIsModalOpen(false);
    setConfirmInput('');
    setErrorMessage(null);
  };

  const handleConfirmReset = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!isPhraseValid || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await api.settings.resetTransactions({
        confirmation_text: CONFIRM_PHRASE,
      });

      await offlineDb.transaction(
        'rw',
        offlineDb.local_parked,
        offlineDb.sync_queue,
        offlineDb.local_active_shift,
        async () => {
          await offlineDb.local_parked.clear();
          await offlineDb.sync_queue.clear();
          await offlineDb.local_active_shift.clear();
        }
      );

      setLastResult(res);
      setIsModalOpen(false);
      setConfirmInput('');
      onTransactionsReset?.();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mereset data transaksi. Pastikan koneksi internet aktif.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <section className="bg-[#FFFFFF] border border-[#FECACA] rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-4 sm:py-5 bg-[#FEF2F2]/70 border-b border-[#FECACA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-lg bg-[#FEE2E2] text-[#DC2626] shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-headline text-base font-bold text-[#991B1B]">
                Zona Berbahaya — Reset Data Transaksi (Khusus Admin)
              </h2>
              <p className="text-xs sm:text-sm text-[#7F1D1D] mt-0.5">
                Menghapus permanen seluruh riwayat transaksi parkir, shift, ringkasan bulanan, dan
                log audit di database Cloudflare D1 (termasuk cache lokal perangkat ini). Data{' '}
                <strong>Pengguna</strong>, <strong>Master Tarif</strong>, dan{' '}
                <strong>Tarif Denda</strong> tetap aman.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openModal}
            className="min-h-[44px] px-4 rounded-lg border border-[#DC2626] bg-[#FFFFFF] hover:bg-[#DC2626] text-[#DC2626] hover:text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shrink-0"
          >
            <Trash2 className="w-4 h-4" />
            <span>Reset Semua Transaksi</span>
          </button>
        </div>

        {lastResult && (
          <div className="px-4 sm:px-6 py-3.5 bg-[#F0FDF4] border-t border-[#BBF7D0] text-xs sm:text-sm text-[#166534] flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-semibold">
                Database transaksi berhasil dibersihkan secara permanen.
              </p>
              <p className="font-mono-tabular text-xs mt-0.5 text-[#15803D]">
                Terhapus: {lastResult.deleted.parking_transactions} transaksi parkir,{' '}
                {lastResult.deleted.shifts} shift, {lastResult.deleted.monthly_summaries} ringkasan
                bulanan, {lastResult.deleted.exception_audit_logs} log audit.
              </p>
            </div>
          </div>
        )}
      </section>

      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-tx-modal-title"
        >
          <div className="w-full max-w-md bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-xl overflow-hidden max-h-[92dvh] overflow-y-auto">
            <div className="px-5 py-4 bg-[#FEF2F2] border-b border-[#FECACA] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[#991B1B]">
                <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0" />
                <h3 id="reset-tx-modal-title" className="font-headline text-base font-bold">
                  Konfirmasi Reset Semua Transaksi
                </h3>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={isSubmitting}
                aria-label="Tutup modal konfirmasi reset"
                className="p-2 rounded-lg text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form className="p-5 space-y-4" onSubmit={(e) => void handleConfirmReset(e)}>
              <div className="p-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs sm:text-sm text-[#7F1D1D] space-y-1.5">
                <p className="font-bold text-[#991B1B]">
                  Tindakan ini bersifat PERMANEN dan tidak dapat dibatalkan!
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-xs">
                  <li>Seluruh tabel transaksi parkir (`parking_transactions`) dikosongkan</li>
                  <li>Seluruh riwayat &amp; shift aktif (`shifts`) dikosongkan</li>
                  <li>Seluruh rekap bulanan (`monthly_summaries`) &amp; log audit dikosongkan</li>
                  <li>Akun pengguna, Master Tarif, dan Tarif Denda TIDAK dihapus</li>
                </ul>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] text-sm font-medium text-[#991B1B]">
                  {errorMessage}
                </div>
              )}

              <div>
                <label
                  htmlFor="reset-tx-confirm-input"
                  className="block text-sm font-semibold text-[#0F172A] mb-1.5"
                >
                  Ketik{' '}
                  <span className="font-mono-tabular font-extrabold text-[#DC2626]">
                    {CONFIRM_PHRASE}
                  </span>{' '}
                  untuk melanjutkan:
                </label>
                <input
                  id="reset-tx-confirm-input"
                  type="text"
                  autoComplete="off"
                  value={confirmInput}
                  onChange={(e) => setConfirmInput(e.target.value)}
                  placeholder={CONFIRM_PHRASE}
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD5E1] font-mono-tabular text-sm font-bold uppercase text-[#0F172A] focus:outline-none focus:border-[#DC2626]"
                />
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={isSubmitting}
                  className="min-h-[44px] px-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-sm font-semibold text-[#475569] disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!isPhraseValid || isSubmitting}
                  className="min-h-[44px] px-5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{isSubmitting ? 'Membersihkan...' : 'Hapus Permanen Sekarang'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
