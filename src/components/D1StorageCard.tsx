import React from 'react';
import { AlertTriangle, Database, Trash2 } from 'lucide-react';
import type { StorageStatusResponse } from '../types/domain';

interface D1StorageCardProps {
  status: StorageStatusResponse | null;
  isLoading: boolean;
  errorMessage: string | null;
  onOpenPurgeModal: () => void;
}

function getProgressBarColorClass(usagePercent: number): string {
  if (usagePercent > 85) {
    return 'bg-[#DC2626]';
  }
  if (usagePercent >= 60) {
    return 'bg-[#D97706]';
  }
  return 'bg-[#16A34A]';
}

function getStatusBadge(usagePercent: number): { label: string; className: string } {
  if (usagePercent > 85) {
    return {
      label: 'Kritis (> 85%)',
      className: 'bg-[#FEF2F2] text-[#991B1B] border-[#DC2626]/40',
    };
  }
  if (usagePercent >= 60) {
    return {
      label: 'Perlu Perhatian',
      className: 'bg-[#FEF3C7] text-[#92400E] border-[#D97706]/40',
    };
  }
  return {
    label: 'Kapasitas Aman',
    className: 'bg-[#DCFCE7] text-[#14532D] border-[#16A34A]/40',
  };
}

export const D1StorageCard: React.FC<D1StorageCardProps> = ({
  status,
  isLoading,
  errorMessage,
  onOpenPurgeModal,
}) => {
  const usagePercent = status?.usage_percent ?? 0;
  const barWidthPercent = status
    ? Math.min(100, Math.max(usagePercent, status.db_size_bytes > 0 ? 1 : 0))
    : 0;
  const progressColorClass = getProgressBarColorClass(usagePercent);
  const statusBadge = getStatusBadge(usagePercent);
  const purgeableCount = status?.counts.purgeable_old_transactions ?? 0;

  return (
    <section
      aria-labelledby="d1-storage-card-title"
      className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-4 sm:p-5 space-y-4 min-w-0"
    >
      {/* Header & Tombol Aksi */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-[#2563EB]" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="d1-storage-card-title"
                className="font-headline text-base font-bold text-[#0F172A] break-words"
              >
                Penyimpanan Database (Cloudflare D1)
              </h3>
              {status && (
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusBadge.className}`}
                >
                  {statusBadge.label}
                </span>
              )}
            </div>
            <p className="text-xs text-[#475569] mt-0.5">
              {status
                ? `Total ${status.counts.total_transactions.toLocaleString('id-ID')} baris rincian transaksi tersimpan (batas paket gratis 500 MB)`
                : 'Pemantauan kapasitas database operasional & riwayat transaksi'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenPurgeModal}
          className="min-h-[44px] w-full sm:w-auto px-3.5 py-2 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shrink-0"
        >
          <Trash2 className="w-4 h-4 shrink-0" />
          <span className="text-center">Bersihkan Rincian Bulan Lama</span>
          {purgeableCount > 0 && (
            <span
              aria-label={`${purgeableCount} baris siap dihapus`}
              className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#DC2626] text-white font-mono-tabular text-[11px] font-bold leading-none shrink-0"
            >
              {purgeableCount.toLocaleString('id-ID')}
            </span>
          )}
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="p-3 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] text-xs sm:text-sm font-semibold text-[#991B1B] flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#DC2626] mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isLoading && !status ? (
        <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Memuat status penyimpanan D1">
          <div className="flex items-center justify-between gap-2">
            <div className="h-4 w-32 rounded bg-[#E2E8F0]" />
            <div className="h-5 w-44 rounded bg-[#E2E8F0]" />
          </div>
          <div className="h-2.5 w-full rounded-full bg-[#F1F5F9]" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="h-16 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]" />
            <div className="h-16 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]" />
            <div className="h-16 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]" />
          </div>
        </div>
      ) : status ? (
        <>
          {/* Ukuran Terpakai & Progress Bar Dinamis */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[#475569]">
                Ukuran Terpakai{isLoading ? ' (Memperbarui...)' : ''}
              </span>
              <span className="font-mono-tabular text-sm sm:text-base font-extrabold text-[#0F172A]">
                {status.db_size_mb.toFixed(2)} MB / {status.max_limit_mb} MB (
                {status.usage_percent.toFixed(1)}%)
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Penggunaan penyimpanan Cloudflare D1"
              aria-valuenow={status.usage_percent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-3 w-full rounded-full bg-[#F1F5F9] border border-[#E2E8F0] overflow-hidden"
            >
              <div
                style={{ width: `${barWidthPercent}%` }}
                className={`h-full rounded-full transition-all duration-300 ${progressColorClass}`}
              />
            </div>
          </div>

          {/* 3 Rincian Ringkas */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 min-w-0">
              <p className="text-xs font-semibold text-[#475569]">Rincian Bulan Ini</p>
              <p className="font-mono-tabular text-lg font-extrabold text-[#0F172A] mt-1">
                {status.counts.current_month_transactions.toLocaleString('id-ID')}{' '}
                <span className="text-xs font-semibold text-[#475569]">baris</span>
              </p>
              <p className="text-[11px] text-[#475569] mt-0.5">
                Transaksi aktif periode berjalan
              </p>
            </div>

            <div
              className={`rounded-lg border p-3.5 min-w-0 ${
                purgeableCount > 0
                  ? 'border-[#DC2626]/40 bg-[#FEF2F2]/70'
                  : 'border-[#E2E8F0] bg-[#F8FAFC]'
              }`}
            >
              <p
                className={`text-xs font-semibold ${
                  purgeableCount > 0 ? 'text-[#991B1B]' : 'text-[#475569]'
                }`}
              >
                Rincian Lama Siap Hapus
              </p>
              <p
                className={`font-mono-tabular text-lg font-extrabold mt-1 ${
                  purgeableCount > 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'
                }`}
              >
                {purgeableCount.toLocaleString('id-ID')}{' '}
                <span
                  className={`text-xs font-semibold ${
                    purgeableCount > 0 ? 'text-[#991B1B]' : 'text-[#475569]'
                  }`}
                >
                  baris
                </span>
              </p>
              <p
                className={`text-[11px] mt-0.5 ${
                  purgeableCount > 0 ? 'text-[#991B1B]' : 'text-[#475569]'
                }`}
              >
                {purgeableCount > 0
                  ? 'Sudah di-rollup & siap di-backup .xlsx'
                  : 'Tidak ada rincian lama yang menumpuk'}
              </p>
            </div>

            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 min-w-0">
              <p className="text-xs font-semibold text-[#475569]">Rangkuman Bulanan</p>
              <p className="font-mono-tabular text-lg font-extrabold text-[#0F172A] mt-1">
                {status.counts.monthly_summaries.toLocaleString('id-ID')}{' '}
                <span className="text-xs font-semibold text-[#475569]">baris</span>
              </p>
              <p className="text-[11px] font-mono-tabular text-[#475569] mt-0.5">
                Total shift tercatat: {status.counts.shifts.toLocaleString('id-ID')}
              </p>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
};
