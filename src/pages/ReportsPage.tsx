import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Car,
  CheckCircle2,
  ChevronDown,
  Crown,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Search,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { D1StorageCard } from '../components/D1StorageCard';
import { PurgeOldDetailsModal } from '../components/PurgeOldDetailsModal';
import { ExceptionAuditTab } from '../components/audit/ExceptionAuditTab';
import { api, ApiClientError } from '../lib/api';
import {
  exportAnnualSummaryToCsv,
  exportReportToPdf,
  exportTransactionsToCsv,
  exportTransactionsToExcel,
} from '../lib/exportReport';
import type {
  DashboardReportResponse,
  ExceptionActionType,
  PaymentMethod,
  PurgeResponse,
  StorageStatusResponse,
  UserRole,
} from '../types/domain';

interface ReportsPageProps {
  userRole: UserRole;
  initialTab?: 'summary' | 'audit';
  initialAuditShiftId?: number | null;
  onClearAuditShift?: () => void;
}

const PAGE_SIZE = 20;

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

function formatDateTimeShort(iso: string | null): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
  })} ${date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function formatMonthLabel(ym: string): string {
  const parts = ym.split('-');
  const year = Number.parseInt(parts[0] ?? '2026', 10);
  const month = Number.parseInt(parts[1] ?? '1', 10);
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' });
}

function getPaymentBadge(method: PaymentMethod | null): { label: string; className: string } {
  switch (method) {
    case 'CASH':
      return {
        label: 'Tunai',
        className: 'bg-[#DCFCE7] text-[#14532D] border-[#16A34A]/40',
      };
    case 'QRIS':
      return {
        label: 'QRIS Statis',
        className: 'bg-[#DBEAFE] text-[#1E3A8A] border-[#2563EB]/40',
      };
    case 'VIP':
      return {
        label: 'Gratis / VIP',
        className: 'bg-[#F3E8FF] text-[#5B21B6] border-[#7C3AED]/40',
      };
    default:
      return {
        label: 'Sedang Parkir',
        className: 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]',
      };
  }
}

export const ReportsPage: React.FC<ReportsPageProps> = ({
  userRole,
  initialTab = 'summary',
  initialAuditShiftId = null,
  onClearAuditShift,
}) => {
  const isAdmin = userRole === 'ADMIN';
  const canViewAudit = userRole === 'ADMIN' || userRole === 'PENGAWAS';
  const [activeTab, setActiveTab] = useState<'summary' | 'audit'>(
    canViewAudit ? initialTab : 'summary'
  );
  const [auditActionFilter, setAuditActionFilter] = useState<'ALL' | ExceptionActionType>('ALL');

  useEffect(() => {
    if (canViewAudit) {
      setActiveTab(initialTab);
    }
  }, [canViewAudit, initialTab]);
  const tableSectionRef = useRef<HTMLElement | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [vehicleTypeFilter, setVehicleTypeFilter] = useState<string>('');
  const [methodFilter, setMethodFilter] = useState<PaymentMethod | ''>('');
  const [page, setPage] = useState<number>(1);

  const [report, setReport] = useState<DashboardReportResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [storageStatus, setStorageStatus] = useState<StorageStatusResponse | null>(null);
  const [isLoadingStorage, setIsLoadingStorage] = useState<boolean>(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [isRollupModalOpen, setIsRollupModalOpen] = useState<boolean>(false);
  const [isPurgeModalOpen, setIsPurgeModalOpen] = useState<boolean>(false);
  const [purgeOldTransactions, setPurgeOldTransactions] = useState<boolean>(false);
  const [isRunningRollup, setIsRunningRollup] = useState<boolean>(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState<boolean>(false);

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 400);
    return () => window.clearTimeout(timerId);
  }, [searchQuery]);

  const loadDashboard = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const parsedVehicleId = vehicleTypeFilter ? Number.parseInt(vehicleTypeFilter, 10) : 0;
      const data = await api.reports.dashboard({
        month: selectedMonth,
        ...(debouncedSearch ? { q: debouncedSearch } : {}),
        ...(parsedVehicleId > 0 ? { vehicle_type_id: parsedVehicleId } : {}),
        ...(methodFilter ? { payment_method: methodFilter } : {}),
        page,
        pageSize: PAGE_SIZE,
      });
      setReport(data);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Gagal memuat dashboard laporan.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [selectedMonth, debouncedSearch, vehicleTypeFilter, methodFilter, page]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const loadStorageStatus = useCallback(async (): Promise<void> => {
    if (!isAdmin) {
      return;
    }
    setIsLoadingStorage(true);
    setStorageError(null);
    try {
      const data = await api.reports.storageStatus();
      setStorageStatus(data);
    } catch (err) {
      setStorageError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat status penyimpanan Cloudflare D1.'
      );
    } finally {
      setIsLoadingStorage(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) {
      setStorageStatus(null);
      setStorageError(null);
      setIsLoadingStorage(false);
      return;
    }
    void loadStorageStatus();
  }, [isAdmin, loadStorageStatus]);

  const handleAuditVipClick = (): void => {
    if (canViewAudit) {
      setAuditActionFilter('VIP');
      setActiveTab('audit');
      return;
    }
    setMethodFilter('VIP');
    setPage(1);
    tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const currentMonthIso = report?.currentMonth ?? new Date().toISOString().slice(0, 7);
  const isHistoricalSelectedMonth = selectedMonth < currentMonthIso;

  const handleConfirmRollup = async (): Promise<void> => {
    setIsRunningRollup(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const shouldPurge = isHistoricalSelectedMonth && purgeOldTransactions;
      const res = await api.reports.rollup({
        billing_month: selectedMonth,
        ...(shouldPurge ? { purge_transactions: true } : {}),
      });
      setIsRollupModalOpen(false);
      setPurgeOldTransactions(false);
      setSuccessMessage(
        `Tutup Buku Bulanan ${res.billing_month} berhasil: ${res.total_vehicles} unit (${formatRupiah(
          res.total_revenue
        )}) tersimpan ke monthly_summaries${
          res.purged_transactions > 0
            ? `, dan ${res.purged_transactions} rincian transaksi lama dibersihkan.`
            : '.'
        }`
      );
      await Promise.all([loadDashboard(), loadStorageStatus()]);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Gagal mengeksekusi Tutup Buku Bulanan.'
      );
    } finally {
      setIsRunningRollup(false);
    }
  };

  const handlePurgeSuccess = async (
    result: PurgeResponse,
    backupFilename: string
  ): Promise<void> => {
    setErrorMessage(null);
    setSuccessMessage(
      `Backup ${backupFilename} berhasil diunduh dan ${result.deleted_rows.toLocaleString('id-ID')} baris rincian bulan ${result.billing_month} telah dihapus permanen.`
    );
    await Promise.all([loadDashboard(), loadStorageStatus()]);
  };

  const maxTrendRevenue = Math.max(
    1,
    ...(report?.monthlyTrend.map((item) => item.total_revenue) ?? [0])
  );
  const maxVehicleUnits = Math.max(
    1,
    ...(report?.vehicleBreakdown.map((item) => item.unit_count) ?? [0])
  );

  const totalTx = report?.transactions.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalTx / PAGE_SIZE));
  const startIdx = totalTx === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(totalTx, page * PAGE_SIZE);

  return (
    <div className="max-w-7xl space-y-6">
      {canViewAudit && (
        <div className="flex items-center gap-2 border-b border-[#E2E8F0] overflow-x-auto whitespace-nowrap">
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
              activeTab === 'summary'
                ? 'border-[#2563EB] text-[#2563EB]'
                : 'border-transparent text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            Ringkasan &amp; Laporan
          </button>
          <button
            type="button"
            onClick={() => {
              setAuditActionFilter('ALL');
              setActiveTab('audit');
            }}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
              activeTab === 'audit'
                ? 'border-[#DC2626] text-[#DC2626]'
                : 'border-transparent text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            Log Audit Pembatalan &amp; VIP
          </button>
        </div>
      )}

      {canViewAudit && activeTab === 'audit' ? (
        <ExceptionAuditTab
          initialActionFilter={auditActionFilter}
          initialShiftId={initialAuditShiftId}
          onClearInitialShift={onClearAuditShift}
        />
      ) : (
        <>
      {/* 1. Header Halaman */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-headline text-xl font-bold text-[#0F172A]">
            Dashboard &amp; Laporan Parkir
          </h2>
          <p className="text-sm text-[#475569] mt-0.5">
            Menampilkan rincian bulan berjalan + agregat rangkuman bulan sebelumnya
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <button
            type="button"
            disabled={isLoading || isLoadingStorage}
            onClick={() => {
              void loadDashboard();
              if (isAdmin) {
                void loadStorageStatus();
              }
            }}
            title="Muat ulang data laporan"
            aria-label="Muat ulang data laporan"
            className="min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoading || isLoadingStorage ? 'animate-spin' : ''}`}
            />
            <span>Refresh</span>
          </button>

          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              setPage(1);
            }}
            aria-label="Pilih bulan laporan"
            className="min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] font-mono-tabular text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
          />

          {/* Mobile Export Dropdown (< md) */}
          <div className="relative md:hidden">
            <button
              type="button"
              disabled={!report}
              onClick={() => setIsExportMenuOpen((prev) => !prev)}
              className="min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-[#475569]" />
              <span>Export</span>
              <ChevronDown className="w-4 h-4 text-[#475569]" />
            </button>

            {isExportMenuOpen && report && (
              <div className="absolute right-0 mt-1.5 w-44 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-lg z-30 py-1">
                <button
                  type="button"
                  onClick={() => {
                    exportTransactionsToCsv(report.transactions.items, report.billingMonth);
                    setIsExportMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] px-3.5 text-left text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] flex items-center gap-2"
                >
                  <Download className="w-4 h-4 text-[#475569]" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportAnnualSummaryToCsv(report);
                    setIsExportMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] px-3.5 text-left text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] flex items-center gap-2"
                >
                  <TrendingUp className="w-4 h-4 text-[#2563EB]" />
                  <span>Export Tahunan CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportTransactionsToExcel(report);
                    setIsExportMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] px-3.5 text-left text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] flex items-center gap-2"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#16A34A]" />
                  <span>Export Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportReportToPdf(report);
                    setIsExportMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] px-3.5 text-left text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] flex items-center gap-2"
                >
                  <FileText className="w-4 h-4 text-[#DC2626]" />
                  <span>Export PDF</span>
                </button>
              </div>
            )}
          </div>

          {/* Desktop & Tablet Export Buttons (md:) */}
          <div className="hidden md:flex items-center gap-2.5">
            <button
              type="button"
              disabled={!report}
              onClick={() =>
                report && exportTransactionsToCsv(report.transactions.items, report.billingMonth)
              }
              className="min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-[#475569]" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              disabled={!report}
              onClick={() => report && exportAnnualSummaryToCsv(report)}
              className="min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <TrendingUp className="w-4 h-4 text-[#2563EB]" />
              <span>Export Tahunan CSV</span>
            </button>

            <button
              type="button"
              disabled={!report}
              onClick={() => report && exportTransactionsToExcel(report)}
              className="min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#16A34A]" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              disabled={!report}
              onClick={() => report && exportReportToPdf(report)}
              className="min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <FileText className="w-4 h-4 text-[#DC2626]" />
              <span>Export PDF</span>
            </button>
          </div>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setIsRollupModalOpen(true)}
                className="min-h-[44px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors max-w-full"
              >
                <Archive className="w-4 h-4 shrink-0" />
                <span>Tutup Buku Bulanan</span>
              </button>

              <button
                type="button"
                onClick={() => setIsPurgeModalOpen(true)}
                className="min-h-[44px] px-3.5 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors max-w-full"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Bersihkan Rincian Bulan Lama</span>
              </button>
            </>
          )}
        </div>
      </div>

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
          className="p-4 rounded-lg border border-[#16A34A]/40 bg-[#DCFCE7] text-sm font-semibold text-[#14532D] flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0 text-[#16A34A]" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* 2. Baris 1 — 4 Kartu KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Total Pendapatan Kumulatif</span>
            <TrendingUp className="w-4 h-4 text-[#2563EB]" />
          </div>
          <p className="font-mono-tabular text-2xl font-extrabold text-[#0F172A] mt-2">
            {formatRupiah(report?.kpis.cumulativeRevenue ?? 0)}
          </p>
          <p className="text-xs font-mono-tabular text-[#475569] mt-1">
            Tahun {report?.reportYear ?? selectedMonth.slice(0, 4)}:{' '}
            {formatRupiah(report?.kpis.yearlyRevenue ?? 0)}
          </p>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Pendapatan Bulan Ini</span>
            <Wallet className="w-4 h-4 text-[#16A34A]" />
          </div>
          <p className="font-mono-tabular text-2xl font-extrabold text-[#0F172A] mt-2">
            {formatRupiah(report?.kpis.currentMonthRevenue ?? 0)}
          </p>
          <p className="text-xs font-mono-tabular text-[#475569] mt-1">
            Tunai {formatRupiah(report?.kpis.currentMonthCash ?? 0)} • QRIS{' '}
            {formatRupiah(report?.kpis.currentMonthQris ?? 0)}
          </p>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Total Kendaraan Bulan Ini</span>
            <Car className="w-4 h-4 text-[#2563EB]" />
          </div>
          <p className="font-mono-tabular text-2xl font-extrabold text-[#0F172A] mt-2">
            {(report?.kpis.currentMonthVehicles ?? 0).toLocaleString('id-ID')} Unit
          </p>
          <p className="text-xs text-[#475569] mt-1">Total unit masuk &amp; keluar tercatat</p>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Karcis Gratis / VIP Bulan Ini</span>
            <Crown className="w-4 h-4 text-[#7C3AED]" />
          </div>
          <div className="flex items-center justify-between gap-2 mt-2">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#F3E8FF] text-[#5B21B6] border border-[#7C3AED]/30 font-mono-tabular text-lg font-extrabold">
              {report?.kpis.currentMonthVipCount ?? 0} Karcis
            </span>
            <button
              type="button"
              onClick={handleAuditVipClick}
              className="text-xs font-bold text-[#7C3AED] hover:underline"
            >
              Lihat Audit →
            </button>
          </div>
          <p className="text-xs text-[#475569] mt-1">Staf, warga lokal &amp; tamu undangan</p>
        </div>
      </div>

      {/* Kartu Pemantau Kapasitas Cloudflare D1 (Khusus ADMIN) */}
      {isAdmin && (
        <D1StorageCard
          status={storageStatus}
          isLoading={isLoadingStorage}
          errorMessage={storageError}
          onOpenPurgeModal={() => setIsPurgeModalOpen(true)}
        />
      )}

      {/* 3. Baris 2 — Visualisasi Data (65% Kiri / 35% Kanan) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Kiri: Grafik Batang Tren Pendapatan Bulanan */}
        <section className="lg:col-span-8 min-w-0 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-4 sm:p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="font-headline text-base font-bold text-[#0F172A]">
                Tren Pendapatan Bulanan
              </h3>
              <p className="text-xs text-[#475569] mt-0.5">
                Gabungan rangkuman tutup buku bulanan dan transaksi bulan berjalan
              </p>
            </div>
          </div>

          {!report || report.monthlyTrend.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-sm text-[#475569]">
              Belum ada data pendapatan bulanan.
            </div>
          ) : (
            <div className="h-60 flex items-end gap-4 pt-6 pb-2 border-b border-[#E2E8F0] overflow-x-auto">
              {report.monthlyTrend.map((item) => {
                const heightPct = Math.max(8, Math.round((item.total_revenue / maxTrendRevenue) * 100));
                return (
                  <div
                    key={item.billing_month}
                    className="flex-1 min-w-[64px] flex flex-col items-center justify-end h-full group"
                  >
                    <span className="text-[11px] font-mono-tabular font-semibold text-[#475569] mb-1.5 whitespace-nowrap">
                      {formatRupiah(item.total_revenue)}
                    </span>
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full max-w-[52px] rounded-t-md transition-all ${
                        item.source === 'live'
                          ? 'bg-[#2563EB]'
                          : 'bg-[#2563EB]/60 group-hover:bg-[#2563EB]'
                      }`}
                      title={`${item.billing_month}: ${formatRupiah(item.total_revenue)} (${item.total_vehicles} unit)`}
                    />
                    <span className="mt-2 text-xs font-mono-tabular font-semibold text-[#0F172A]">
                      {formatMonthLabel(item.billing_month)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Kanan: Rincian per Jenis Kendaraan Bulan Ini */}
        <section className="lg:col-span-4 min-w-0 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-4 sm:p-6">
          <h3 className="font-headline text-base font-bold text-[#0F172A]">
            Rincian per Jenis Kendaraan
          </h3>
          <p className="text-xs text-[#475569] mt-0.5 mb-5">Bulan {selectedMonth}</p>

          <div className="space-y-4">
            {(report?.vehicleBreakdown ?? []).map((item) => {
              const widthPct =
                item.unit_count === 0
                  ? 0
                  : Math.max(6, Math.round((item.unit_count / maxVehicleUnits) * 100));
              return (
                <div key={item.vehicle_type_id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0F172A]">{item.vehicle_name}</span>
                    <span className="font-mono-tabular font-bold text-[#0F172A]">
                      {item.unit_count} unit • {formatRupiah(item.total_revenue)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      style={{ width: `${widthPct}%` }}
                      className="h-full rounded-full bg-[#2563EB] transition-all"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* 4. Baris 3 — Tabel Rincian Transaksi Bulan Berjalan */}
      <section
        ref={tableSectionRef}
        className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden"
      >
        <div className="px-6 py-5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-headline text-base font-bold text-[#0F172A]">
              Rincian Transaksi Bulan {selectedMonth}
            </h3>
            <p className="text-xs text-[#475569] mt-0.5">
              Daftar karcis masuk dan penyelesaian pembayaran
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari awalan Plat / No. Karcis..."
                className="min-h-[44px] w-full pl-9 pr-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:bg-[#FFFFFF]"
              />
            </div>

            <select
              value={vehicleTypeFilter}
              onChange={(e) => {
                setVehicleTypeFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter jenis kendaraan"
              className="min-h-[44px] flex-1 sm:flex-none px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
            >
              <option value="">Semua Jenis</option>
              {(report?.vehicles ?? []).map((v) => (
                <option key={v.id} value={String(v.id)}>
                  {v.name}
                </option>
              ))}
            </select>

            <select
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value as PaymentMethod | '');
                setPage(1);
              }}
              aria-label="Filter metode bayar"
              className="min-h-[44px] flex-1 sm:flex-none px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
            >
              <option value="">Semua Metode</option>
              <option value="CASH">Tunai</option>
              <option value="QRIS">QRIS Statis</option>
              <option value="VIP">Gratis / VIP</option>
            </select>
          </div>
        </div>

        {/* Mobile Card List (< md) */}
        <div className="md:hidden divide-y divide-[#E2E8F0]">
          {isLoading ? (
            <div className="p-6 text-center text-sm text-[#475569]">Memuat rincian transaksi...</div>
          ) : !report || report.transactions.items.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#475569]">
              Belum ada transaksi pada bulan {selectedMonth} yang sesuai filter.
            </div>
          ) : (
            report.transactions.items.map((tx) => {
              const badge = getPaymentBadge(tx.payment_method);
              return (
                <div key={tx.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono-tabular text-base font-extrabold text-[#0F172A]">
                        {tx.plate_number || '—'}
                      </span>
                      <div className="text-xs text-[#475569] mt-0.5">
                        <span className="font-mono-tabular font-semibold text-[#0F172A]">
                          {tx.ticket_number}
                        </span>{' '}
                        • {tx.vehicle_name || 'Ditentukan di Keluar'}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="font-mono-tabular text-[#475569]">
                      Masuk {formatDateTimeShort(tx.entry_time)}
                    </span>
                    <span className="font-mono-tabular text-sm font-extrabold text-[#0F172A]">
                      {formatRupiah(tx.amount)}
                    </span>
                  </div>

                  {tx.vip_reason && (
                    <p className="text-xs text-[#5B21B6] bg-[#F3E8FF] px-2.5 py-1 rounded">
                      VIP: {tx.vip_reason}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop & Tablet Table (md:) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold uppercase tracking-wider text-[#475569]">
                <th className="py-3.5 px-5">No. Karcis</th>
                <th className="py-3.5 px-5">Waktu Masuk / Keluar</th>
                <th className="py-3.5 px-5">Plat Nomor</th>
                <th className="py-3.5 px-5">Jenis</th>
                <th className="py-3.5 px-5">Metode Bayar</th>
                <th className="py-3.5 px-5">Nominal</th>
                <th className="py-3.5 px-5">Keterangan VIP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-8 px-6 text-center text-[#475569]">
                    Memuat rincian transaksi...
                  </td>
                </tr>
              ) : !report || report.transactions.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-6 text-center text-[#475569]">
                    Belum ada transaksi pada bulan {selectedMonth} yang sesuai filter.
                  </td>
                </tr>
              ) : (
                report.transactions.items.map((tx) => {
                  const badge = getPaymentBadge(tx.payment_method);
                  return (
                    <tr key={tx.id} className="hover:bg-[#F8FAFC]/80 transition-colors">
                      <td className="py-3.5 px-5 font-mono-tabular font-semibold text-[#0F172A]">
                        {tx.ticket_number}
                      </td>
                      <td className="py-3.5 px-5 font-mono-tabular text-xs text-[#475569] whitespace-nowrap">
                        <div>Masuk: {formatDateTimeShort(tx.entry_time)}</div>
                        <div>Keluar: {formatDateTimeShort(tx.exit_time)}</div>
                      </td>
                      <td className="py-3.5 px-5 font-mono-tabular font-bold text-[#0F172A]">
                        {tx.plate_number || '—'}
                      </td>
                      <td className="py-3.5 px-5 text-[#0F172A]">
                        {tx.vehicle_name || 'Ditentukan di Keluar'}
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 font-mono-tabular font-bold text-[#0F172A]">
                        {formatRupiah(tx.amount)}
                      </td>
                      <td className="py-3.5 px-5 text-xs text-[#475569]">
                        {tx.vip_reason ?? '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-6 py-4 border-t border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-4">
          <span className="text-xs font-medium text-[#475569]">
            Menampilkan <span className="font-mono-tabular font-bold text-[#0F172A]">{startIdx}–{endIdx}</span>{' '}
            dari <span className="font-mono-tabular font-bold text-[#0F172A]">{totalTx}</span>{' '}
            transaksi bulan ini
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[40px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
            >
              Sebelumnya
            </button>
            <span className="text-xs font-mono-tabular font-semibold text-[#475569] px-2">
              Hal {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[40px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </section>

      {/* Modal Konfirmasi Tutup Buku Bulanan */}
      {isRollupModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rollup-modal-title"
        >
          <div className="w-full max-w-md bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <h3 id="rollup-modal-title" className="font-headline text-lg font-bold text-[#0F172A]">
                Tutup Buku Bulanan ({selectedMonth})
              </h3>
              <button
                type="button"
                onClick={() => setIsRollupModalOpen(false)}
                aria-label="Tutup modal"
                className="p-2 rounded-lg text-[#475569] hover:bg-[#F8FAFC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-[#475569]">
                Proses ini akan mengagregasi seluruh transaksi berstatus{' '}
                <span className="font-mono-tabular font-semibold text-[#0F172A]">COMPLETED</span>{' '}
                pada bulan <span className="font-mono-tabular font-bold">{selectedMonth}</span> dan
                menyimpannya ke tabel ringkasan{' '}
                <span className="font-mono-tabular font-semibold text-[#0F172A]">
                  monthly_summaries
                </span>
                .
              </p>

              {isHistoricalSelectedMonth && (
                <label className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={purgeOldTransactions}
                    onChange={(e) => setPurgeOldTransactions(e.target.checked)}
                    className="mt-0.5 rounded text-[#2563EB] focus:ring-[#2563EB]"
                  />
                  <span className="text-xs text-[#475569] leading-relaxed">
                    Bersihkan rincian transaksi lama bulan{' '}
                    <span className="font-mono-tabular font-bold text-[#0F172A]">
                      {selectedMonth}
                    </span>{' '}
                    dari <code className="font-mono-tabular">parking_transactions</code> setelah
                    berhasil masuk ke <code className="font-mono-tabular">monthly_summaries</code>.
                  </span>
                </label>
              )}

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsRollupModalOpen(false)}
                  className="min-h-[44px] px-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-sm font-semibold text-[#475569] hover:bg-[#F8FAFC]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isRunningRollup}
                  onClick={() => void handleConfirmRollup()}
                  className="min-h-[44px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {isRunningRollup ? 'Memproses...' : 'Ya, Jalankan Tutup Buku'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal Bersihkan Rincian Bulan Lama (Khusus ADMIN) */}
      {isAdmin && (
        <PurgeOldDetailsModal
          isOpen={isPurgeModalOpen}
          onClose={() => setIsPurgeModalOpen(false)}
          onPurgeSuccess={handlePurgeSuccess}
        />
      )}
        </>
      )}
    </div>
  );
};
