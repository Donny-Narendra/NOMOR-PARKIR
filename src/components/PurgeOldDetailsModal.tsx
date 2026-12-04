import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2, Trash2, X } from 'lucide-react';
import { api, ApiClientError } from '../lib/api';
import type { PurgeableMonthItem, PurgeResponse } from '../types/domain';
import { exportMonthBackupXlsx } from '../utils/exportMonthBackupXlsx';

type PurgeStage = 'idle' | 'downloading' | 'purging';

interface PurgeOldDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPurgeSuccess: (result: PurgeResponse, backupFilename: string) => Promise<void> | void;
}

function formatMonthLong(ym: string): string {
  const parts = ym.split('-');
  const year = Number.parseInt(parts[0] ?? '2026', 10);
  const month = Number.parseInt(parts[1] ?? '1', 10);
  const date = new Date(year, month - 1, 1);
  if (Number.isNaN(date.getTime())) {
    return ym;
  }
  return date.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

export const PurgeOldDetailsModal: React.FC<PurgeOldDetailsModalProps> = ({
  isOpen,
  onClose,
  onPurgeSuccess,
}) => {
  const [months, setMonths] = useState<PurgeableMonthItem[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [isConfirmed, setIsConfirmed] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [purgeStage, setPurgeStage] = useState<PurgeStage>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;
    setMonths([]);
    setSelectedMonth('');
    setIsConfirmed(false);
    setErrorMessage(null);
    setIsSubmitting(false);
    setPurgeStage('idle');
    setIsLoading(true);

    void (async () => {
      try {
        const items = await api.reports.purgeableMonths();
        if (cancelled) {
          return;
        }
        setMonths(items);
        const firstItem = items[0];
        setSelectedMonth(firstItem ? firstItem.billing_month : '');
      } catch (err) {
        if (cancelled) {
          return;
        }
        setErrorMessage(
          err instanceof ApiClientError
            ? err.message
            : 'Gagal memuat daftar bulan yang dapat dibersihkan.'
        );
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const handleExecutePurge = async (): Promise<void> => {
    if (!selectedMonth || !isConfirmed || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setPurgeStage('downloading');

    let backupFilename: string;
    try {
      const exportData = await api.reports.exportMonth(selectedMonth);
      if (
        !exportData ||
        exportData.billing_month !== selectedMonth ||
        !Array.isArray(exportData.rows) ||
        !Array.isArray(exportData.summaries)
      ) {
        throw new Error('Data backup bulan tidak valid.');
      }

      backupFilename = exportMonthBackupXlsx(exportData);

      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 500);
      });
    } catch {
      setErrorMessage(
        'Gagal mengunduh backup Excel (.xlsx). Penghapusan dibatalkan agar data tetap aman.'
      );
      setPurgeStage('idle');
      setIsSubmitting(false);
      return;
    }

    setPurgeStage('purging');
    try {
      const result = await api.reports.purge({ billing_month: selectedMonth });
      await onPurgeSuccess(result, backupFilename);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal membersihkan rincian transaksi bulan terpilih.'
      );
    } finally {
      setPurgeStage('idle');
      setIsSubmitting(false);
    }
  };

  const progressText =
    purgeStage === 'downloading'
      ? '1/2 Menyiapkan & mengunduh backup Excel (.xlsx)...'
      : purgeStage === 'purging'
        ? '2/2 Menghapus rincian di D1...'
        : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="purge-modal-title"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 flex items-center justify-center shrink-0">
              <Trash2 className="w-4 h-4 text-[#DC2626]" />
            </div>
            <h3
              id="purge-modal-title"
              className="font-headline text-base sm:text-lg font-bold text-[#0F172A] leading-snug"
            >
              Bersihkan Rincian Bulan Lama (Hard Delete)
            </h3>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Tutup modal"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] text-sm font-semibold text-[#991B1B] flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#DC2626] mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {progressText && (
            <div
              role="status"
              aria-live="polite"
              className="p-3.5 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] text-sm font-semibold text-[#1E40AF] flex items-center gap-2.5"
            >
              <Loader2 className="w-4 h-4 shrink-0 text-[#2563EB] animate-spin" />
              <span>{progressText}</span>
            </div>
          )}

          {isLoading ? (
            <div className="py-10 text-center text-sm font-medium text-[#475569]">
              Memeriksa daftar bulan lama yang sudah di-rollup...
            </div>
          ) : months.length === 0 ? (
            <div className="py-6 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full bg-[#DCFCE7] border border-[#16A34A]/30 flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6 text-[#16A34A]" />
              </div>
              <p className="text-sm font-semibold text-[#0F172A] max-w-sm mx-auto leading-relaxed">
                Tidak ada rincian bulan lama yang perlu dibersihkan. Penyimpanan sudah optimal.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-sm font-semibold text-[#0F172A] transition-colors"
                >
                  Tutup
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Daftar Pilihan Bulan */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                  Pilih Bulan untuk Dibersihkan
                </p>
                <div className="space-y-2 max-h-52 overflow-y-auto pr-0.5">
                  {months.map((item) => {
                    const isSelected = selectedMonth === item.billing_month;
                    return (
                      <label
                        key={item.billing_month}
                        className={`min-h-[56px] p-3.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors ${
                          isSelected
                            ? 'border-[#DC2626] bg-[#FEF2F2]/60'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9]/70'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <input
                            type="radio"
                            name="purge-billing-month"
                            value={item.billing_month}
                            checked={isSelected}
                            disabled={isSubmitting}
                            onChange={() => {
                              setSelectedMonth(item.billing_month);
                              setIsConfirmed(false);
                              setErrorMessage(null);
                            }}
                            className="mt-1 text-[#DC2626] focus:ring-[#DC2626] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-tabular text-sm font-bold text-[#0F172A]">
                                {item.billing_month}
                              </span>
                              <span className="text-xs font-medium text-[#475569]">
                                ({formatMonthLong(item.billing_month)})
                              </span>
                            </div>
                            <p className="text-xs font-mono-tabular text-[#475569] mt-0.5">
                              <span className="font-bold text-[#0F172A]">
                                {item.detail_rows_count.toLocaleString('id-ID')}
                              </span>{' '}
                              baris rincian akan dihapus •{' '}
                              {item.summary_total_vehicles.toLocaleString('id-ID')} unit di rangkuman
                            </p>
                          </div>
                        </div>

                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#DCFCE7] text-[#14532D] border border-[#16A34A]/40 shrink-0">
                          Sudah Di-rollup
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Kotak Peringatan Merah */}
              <div className="p-3.5 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] text-xs sm:text-sm text-[#991B1B] leading-relaxed flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0 text-[#DC2626] mt-0.5" />
                <p>
                  Penghapusan bersifat{' '}
                  <strong className="font-bold text-[#7F1D1D]">PERMANEN (Hard Delete)</strong>. Data
                  rincian yang dihapus tidak dapat dikembalikan dari aplikasi. File backup Excel
                  (.xlsx) akan otomatis diunduh sebelum penghapusan. Angka laporan bulanan &amp;
                  tahunan tetap aman di Rangkuman Bulanan.
                </p>
              </div>

              {/* Checkbox Pengaman */}
              <label className="min-h-[44px] p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isConfirmed}
                  disabled={isSubmitting}
                  onChange={(e) => setIsConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#DC2626] focus:ring-[#DC2626] shrink-0"
                />
                <span className="text-xs sm:text-sm font-semibold text-[#0F172A] leading-snug">
                  Saya mengerti data rincian tidak dapat dikembalikan setelah dihapus.
                </span>
              </label>

              {/* Footer Aksi */}
              <div className="pt-1 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="min-h-[44px] px-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-sm font-semibold text-[#475569] transition-colors disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!selectedMonth || !isConfirmed || isSubmitting}
                  onClick={() => void handleExecutePurge()}
                  className="min-h-[44px] px-5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {purgeStage === 'downloading'
                      ? '1/2 Mengunduh Backup...'
                      : purgeStage === 'purging'
                        ? '2/2 Menghapus Rincian...'
                        : 'Unduh Backup Excel (.xlsx) & Hapus Permanen'}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
