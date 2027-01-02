import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crown,
  FileSpreadsheet,
  Flag,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { api, ApiClientError } from '../../lib/api';
import type {
  ExceptionActionType,
  ExceptionAuditLogItem,
  ExceptionAuditSummary,
  ExceptionReviewStatus,
} from '../../types/domain';
import { exportAuditExceptionsXlsx } from '../../utils/exportAuditExceptionsXlsx';

interface ExceptionAuditTabProps {
  initialActionFilter?: 'ALL' | ExceptionActionType;
  initialShiftId?: number | null;
  onClearInitialShift?: () => void;
}

const AUDIT_PAGE_LIMIT = 20;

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
  })} WIB`;
}

function getActionBadge(actionType: ExceptionActionType): {
  label: string;
  className: string;
} {
  switch (actionType) {
    case 'CANCELLED':
      return {
        label: 'BATAL',
        className: 'bg-[#FEF2F2] text-[#DC2626] border-[#DC2626]/30',
      };
    case 'VIP':
      return {
        label: 'VIP',
        className: 'bg-[#F5F3FF] text-[#7C3AED] border-[#7C3AED]/30',
      };
    case 'LOST_TICKET':
      return {
        label: 'KARCIS HILANG',
        className: 'bg-[#FFFBEB] text-[#B45309] border-[#D97706]/40',
      };
    case 'DOWNGRADE':
      return {
        label: 'TURUN KATEGORI',
        className: 'bg-[#FFF7ED] text-[#C2410C] border-[#EA580C]/40',
      };
    case 'GATE_OVERRIDE':
      return {
        label: 'PORTAL DARURAT',
        className: 'bg-[#FEF2F2] text-[#B91C1C] border-[#DC2626]/40',
      };
  }
}

function getReviewBadge(status: ExceptionReviewStatus): { label: string; className: string } {
  switch (status) {
    case 'APPROVED':
      return {
        label: 'Disetujui',
        className: 'bg-[#F0FDF4] text-[#15803D] border-[#16A34A]/30',
      };
    case 'FLAGGED':
      return {
        label: 'Mencurigakan',
        className: 'bg-[#FEF2F2] text-[#DC2626] border-[#DC2626]/30',
      };
    default:
      return {
        label: 'Menunggu Review',
        className: 'bg-[#FFFBEB] text-[#D97706] border-[#D97706]/30',
      };
  }
}

export const ExceptionAuditTab: React.FC<ExceptionAuditTabProps> = ({
  initialActionFilter = 'ALL',
  initialShiftId = null,
  onClearInitialShift,
}) => {
  const [billingMonth, setBillingMonth] = useState<string>(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [actionType, setActionType] = useState<'ALL' | ExceptionActionType>(
    initialActionFilter
  );
  const [reviewStatus, setReviewStatus] = useState<'ALL' | ExceptionReviewStatus>('ALL');
  const [shiftIdFilter, setShiftIdFilter] = useState<number | null>(initialShiftId);
  const [page, setPage] = useState<number>(1);

  const [items, setItems] = useState<ExceptionAuditLogItem[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [summary, setSummary] = useState<ExceptionAuditSummary>({
    cancelled_count: 0,
    cancelled_amount: 0,
    vip_count: 0,
    vip_amount: 0,
    pending_review_count: 0,
    lost_ticket_count: 0,
    lost_ticket_amount: 0,
    downgrade_count: 0,
    downgrade_amount: 0,
    gate_override_count: 0,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    setActionType(initialActionFilter);
    setPage(1);
  }, [initialActionFilter]);

  useEffect(() => {
    setShiftIdFilter(initialShiftId);
    setPage(1);
  }, [initialShiftId]);

  const loadExceptions = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await api.audit.listExceptions({
        billing_month: billingMonth,
        action_type: actionType,
        review_status: reviewStatus,
        shift_id: shiftIdFilter ?? undefined,
        page,
        limit: AUDIT_PAGE_LIMIT,
      });
      setItems(res.items);
      setTotal(res.total);
      setSummary(res.summary);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Gagal memuat Log Audit.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [billingMonth, actionType, reviewStatus, shiftIdFilter, page]);

  useEffect(() => {
    void loadExceptions();
  }, [loadExceptions]);

  const handleReview = async (
    id: string,
    status: 'APPROVED' | 'FLAGGED'
  ): Promise<void> => {
    setReviewingId(id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await api.audit.reviewException(id, { review_status: status });
      setSuccessMessage(
        status === 'APPROVED'
          ? 'Entri audit ditandai Disetujui.'
          : 'Entri audit ditandai Mencurigakan.'
      );
      await loadExceptions();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Gagal menyimpan review audit.'
      );
    } finally {
      setReviewingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / AUDIT_PAGE_LIMIT));
  const lostTicketCount = summary.lost_ticket_count ?? 0;
  const lostTicketAmount = summary.lost_ticket_amount ?? 0;
  const downgradeCount = summary.downgrade_count ?? 0;
  const downgradeAmount = summary.downgrade_amount ?? 0;
  const gateOverrideCount = summary.gate_override_count ?? 0;

  return (
    <div className="space-y-6">
      {errorMessage && (
        <div className="p-3.5 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] text-sm font-medium text-[#DC2626] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}
      {successMessage && (
        <div className="p-3.5 rounded-lg border border-[#16A34A]/30 bg-[#F0FDF4] text-sm font-medium text-[#15803D] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* 3 Kartu Ringkasan Atas */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Total Dibatalkan</span>
            <XCircle className="w-4 h-4 text-[#DC2626]" />
          </div>
          <p className="font-mono-tabular text-2xl font-extrabold text-[#DC2626] mt-2">
            {formatRupiah(summary.cancelled_amount)}
          </p>
          <p className="font-mono-tabular text-xs text-[#475569] mt-1">
            {summary.cancelled_count} Transaksi CANCELLED
          </p>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Total Gratis / VIP</span>
            <Crown className="w-4 h-4 text-[#7C3AED]" />
          </div>
          <p className="font-mono-tabular text-2xl font-extrabold text-[#7C3AED] mt-2">
            {formatRupiah(summary.vip_amount)}
          </p>
          <p className="font-mono-tabular text-xs text-[#475569] mt-1">
            {summary.vip_count} Karcis Gratis / VIP
          </p>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Menunggu Persetujuan Pengawas</span>
            <Clock className="w-4 h-4 text-[#D97706]" />
          </div>
          <p className="font-mono-tabular text-2xl font-extrabold text-[#0F172A] mt-2">
            {summary.pending_review_count} Item
          </p>
          <p className="text-xs text-[#475569] mt-1">Perlu verifikasi Pengawas / Admin</p>
        </div>
      </div>

      {(lostTicketCount > 0 || downgradeCount > 0 || gateOverrideCount > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {lostTicketCount > 0 && (
            <div className="bg-[#FFFBEB] border border-[#D97706]/30 rounded-lg px-4 py-3 flex items-center justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#B45309] uppercase tracking-wider">
                  Karcis Hilang
                </p>
                <p className="font-mono-tabular text-xs text-[#92400E] mt-0.5">
                  {lostTicketCount} Kejadian LOST_TICKET
                </p>
              </div>
              <p className="font-mono-tabular text-sm sm:text-base font-extrabold text-[#B45309] whitespace-nowrap">
                {formatRupiah(lostTicketAmount)}
              </p>
            </div>
          )}

          {downgradeCount > 0 && (
            <div className="bg-[#FFF7ED] border border-[#EA580C]/30 rounded-lg px-4 py-3 flex items-center justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#C2410C] uppercase tracking-wider">
                  Turun Kategori
                </p>
                <p className="font-mono-tabular text-xs text-[#9A3412] mt-0.5">
                  {downgradeCount} Kejadian DOWNGRADE
                </p>
              </div>
              <p className="font-mono-tabular text-sm sm:text-base font-extrabold text-[#C2410C] whitespace-nowrap">
                {formatRupiah(downgradeAmount)}
              </p>
            </div>
          )}

          {gateOverrideCount > 0 && (
            <div className="bg-[#FEF2F2] border border-[#DC2626]/30 rounded-lg px-4 py-3 flex items-center justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#B91C1C] uppercase tracking-wider">
                  Portal Darurat
                </p>
                <p className="font-mono-tabular text-xs text-[#991B1B] mt-0.5">
                  {gateOverrideCount} Kejadian GATE_OVERRIDE
                </p>
              </div>
              <p className="font-mono-tabular text-sm sm:text-base font-extrabold text-[#B91C1C] whitespace-nowrap">
                {gateOverrideCount}x Buka
              </p>
            </div>
          )}
        </div>
      )}

      {/* Filter Bar & Export Excel */}
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#E2E8F0] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="month"
              value={billingMonth}
              onChange={(e) => {
                setBillingMonth(e.target.value);
                setPage(1);
              }}
              aria-label="Filter bulan audit"
              className="min-h-[44px] w-full sm:w-auto max-w-full px-3 rounded-lg border border-[#E2E8F0] text-sm font-mono-tabular text-[#0F172A] bg-[#FFFFFF]"
            />
            <select
              value={actionType}
              onChange={(e) => {
                setActionType(e.target.value as 'ALL' | ExceptionActionType);
                setPage(1);
              }}
              aria-label="Filter jenis pengecualian"
              className="min-h-[44px] w-full sm:w-auto max-w-full px-3 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] bg-[#FFFFFF]"
            >
              <option value="ALL">Semua Jenis Pengecualian</option>
              <option value="CANCELLED">Dibatalkan (BATAL)</option>
              <option value="VIP">Gratis / VIP</option>
              <option value="LOST_TICKET">Karcis Hilang</option>
              <option value="DOWNGRADE">Turun Kategori</option>
              <option value="GATE_OVERRIDE">Buka Portal Darurat</option>
            </select>
            <select
              value={reviewStatus}
              onChange={(e) => {
                setReviewStatus(e.target.value as 'ALL' | ExceptionReviewStatus);
                setPage(1);
              }}
              aria-label="Filter status review"
              className="min-h-[44px] w-full sm:w-auto max-w-full px-3 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] bg-[#FFFFFF]"
            >
              <option value="ALL">Semua Status Review</option>
              <option value="PENDING_REVIEW">Menunggu Review</option>
              <option value="APPROVED">Disetujui</option>
              <option value="FLAGGED">Mencurigakan</option>
            </select>
            {shiftIdFilter !== null && (
              <button
                type="button"
                onClick={() => {
                  setShiftIdFilter(null);
                  onClearInitialShift?.();
                  setPage(1);
                }}
                className="min-h-[44px] px-3 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] text-xs font-semibold text-[#1E3A8A] inline-flex items-center gap-1.5"
              >
                <span className="font-mono-tabular">Shift #{shiftIdFilter}</span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadExceptions()}
              disabled={isLoading}
              className="min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-sm font-semibold text-[#0F172A] inline-flex items-center gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => exportAuditExceptionsXlsx(items, summary, billingMonth)}
              className="min-h-[44px] px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Export Excel (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Mobile Card List (< md) */}
        <div className="md:hidden divide-y divide-[#E2E8F0]">
          {isLoading ? (
            <div className="p-6 text-center text-sm text-[#475569]">Memuat log audit...</div>
          ) : items.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#475569]">
              Tidak ada data pengecualian untuk filter yang dipilih.
            </div>
          ) : (
            items.map((item) => {
              const reviewBadge = getReviewBadge(item.review_status);
              const actionBadge = getActionBadge(item.action_type);
              return (
                <div key={item.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${actionBadge.className}`}
                        >
                          {actionBadge.label}
                        </span>
                        <span className="font-mono-tabular font-extrabold text-sm text-[#0F172A] truncate">
                          {item.plate_number}
                        </span>
                      </div>
                      <p className="font-mono-tabular text-xs text-[#475569] mt-1">
                        {item.ticket_number} • {item.vehicle_type_name}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono-tabular text-sm font-extrabold text-[#0F172A]">
                        {formatRupiah(item.normal_rate)}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-[#475569]">
                        {formatDateTimeShort(item.created_at)}
                      </p>
                    </div>
                  </div>

                  <div className="text-xs bg-[#F8FAFC] p-3 rounded-lg border border-[#E2E8F0] space-y-1">
                    <p className="font-semibold text-[#0F172A]">{item.reason_category}</p>
                    {item.reason_notes && (
                      <p className="text-[#475569]">{item.reason_notes}</p>
                    )}
                    <p className="text-[#475569]">
                      Petugas: <span className="font-semibold text-[#0F172A]">{item.actor_name}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${reviewBadge.className}`}
                    >
                      {reviewBadge.label}
                      {item.reviewed_by_name ? ` • ${item.reviewed_by_name}` : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={reviewingId === item.id || item.review_status === 'APPROVED'}
                        onClick={() => void handleReview(item.id, 'APPROVED')}
                        className="min-h-[38px] px-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Setujui</span>
                      </button>
                      <button
                        type="button"
                        disabled={reviewingId === item.id || item.review_status === 'FLAGGED'}
                        onClick={() => void handleReview(item.id, 'FLAGGED')}
                        className="min-h-[38px] px-3 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span>Mencurigakan</span>
                      </button>
                    </div>
                  </div>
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
                <th className="py-3.5 px-4">Waktu</th>
                <th className="py-3.5 px-4">No. Karcis &amp; Plat</th>
                <th className="py-3.5 px-4">Jenis</th>
                <th className="py-3.5 px-4">Alasan &amp; Catatan</th>
                <th className="py-3.5 px-4">Petugas</th>
                <th className="py-3.5 px-4 text-right">Potensi Nominal</th>
                <th className="py-3.5 px-4">Status &amp; Penyetuju</th>
                <th className="py-3.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-8 px-6 text-center text-[#475569]">
                    Memuat log audit...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-6 text-center text-[#475569]">
                    Tidak ada data pengecualian untuk filter yang dipilih.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const reviewBadge = getReviewBadge(item.review_status);
                  const actionBadge = getActionBadge(item.action_type);
                  return (
                    <tr key={item.id} className="hover:bg-[#F8FAFC]/80 transition-colors">
                      <td className="py-3 px-4 font-mono-tabular text-xs text-[#475569] whitespace-nowrap">
                        {formatDateTimeShort(item.created_at)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono-tabular font-bold text-[#0F172A]">
                          {item.plate_number}
                        </div>
                        <div className="font-mono-tabular text-xs text-[#475569]">
                          {item.ticket_number} • {item.vehicle_type_name}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${actionBadge.className}`}
                        >
                          {actionBadge.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <p className="font-semibold text-[#0F172A] text-xs">
                          {item.reason_category}
                        </p>
                        {item.reason_notes && (
                          <p className="text-xs text-[#475569] truncate" title={item.reason_notes}>
                            {item.reason_notes}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-[#0F172A]">
                        {item.actor_name}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular font-bold text-[#0F172A] whitespace-nowrap">
                        {formatRupiah(item.normal_rate)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${reviewBadge.className}`}
                        >
                          {reviewBadge.label}
                        </span>
                        {item.reviewed_by_name && (
                          <p className="text-[11px] text-[#475569] mt-1">
                            Oleh {item.reviewed_by_name}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={reviewingId === item.id || item.review_status === 'APPROVED'}
                            onClick={() => void handleReview(item.id, 'APPROVED')}
                            className="min-h-[34px] px-2.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Setujui</span>
                          </button>
                          <button
                            type="button"
                            disabled={reviewingId === item.id || item.review_status === 'FLAGGED'}
                            onClick={() => void handleReview(item.id, 'FLAGGED')}
                            className="min-h-[34px] px-2.5 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <Flag className="w-3.5 h-3.5" />
                            <span>Mencurigakan</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between text-xs text-[#475569]">
          <span className="font-mono-tabular">
            Total {total} entri • Halaman {page} / {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[36px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] font-semibold text-[#0F172A] disabled:opacity-50"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages || isLoading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[36px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] font-semibold text-[#0F172A] disabled:opacity-50"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
