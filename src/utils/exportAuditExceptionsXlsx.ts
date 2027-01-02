import * as XLSX from 'xlsx';
import type {
  ExceptionActionType,
  ExceptionAuditLogItem,
  ExceptionAuditSummary,
} from '../types/domain';

function formatActionTypeLabel(actionType: ExceptionActionType): string {
  switch (actionType) {
    case 'CANCELLED':
      return 'BATAL';
    case 'VIP':
      return 'VIP';
    case 'LOST_TICKET':
      return 'KARCIS HILANG';
    case 'DOWNGRADE':
      return 'TURUN KATEGORI';
    case 'GATE_OVERRIDE':
      return 'BUKA PORTAL MANUAL';
  }
}

function formatWibDateTime(iso: string | null): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })} ${date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  })} WIB`;
}

export function exportAuditExceptionsXlsx(
  items: ExceptionAuditLogItem[],
  summary: ExceptionAuditSummary,
  billingMonth: string
): void {
  const wb = XLSX.utils.book_new();

  const summaryRows: Array<Record<string, string | number>> = [
    {
      Kategori: 'Total Dibatalkan (CANCELLED)',
      Jumlah_Unit: summary.cancelled_count,
      Potensi_Nominal_Rp: summary.cancelled_amount,
    },
    {
      Kategori: 'Total Gratis / VIP',
      Jumlah_Unit: summary.vip_count,
      Potensi_Nominal_Rp: summary.vip_amount,
    },
    {
      Kategori: 'Total Karcis Hilang (LOST_TICKET)',
      Jumlah_Unit: summary.lost_ticket_count ?? 0,
      Potensi_Nominal_Rp: summary.lost_ticket_amount ?? 0,
    },
    {
      Kategori: 'Total Turun Kategori (DOWNGRADE)',
      Jumlah_Unit: summary.downgrade_count ?? 0,
      Potensi_Nominal_Rp: summary.downgrade_amount ?? 0,
    },
    {
      Kategori: 'Menunggu Persetujuan Pengawas',
      Jumlah_Unit: summary.pending_review_count,
      Potensi_Nominal_Rp: 0,
    },
  ];
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 36 }, { wch: 14 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan Audit');

  const detailRows: Array<Record<string, string | number>> = items.map((item) => ({
    Waktu: formatWibDateTime(item.created_at),
    No_Karcis: item.ticket_number,
    Plat_Nomor: item.plate_number,
    Jenis_Kendaraan: item.vehicle_type_name,
    Jenis_Pengecualian: formatActionTypeLabel(item.action_type),
    Alasan: item.reason_category,
    Catatan: item.reason_notes ?? '-',
    Petugas: item.actor_name,
    Potensi_Nominal_Rp: Number(item.normal_rate ?? 0),
    Status_Review: item.review_status,
    Penyetuju: item.reviewed_by_name ?? '-',
    Waktu_Review: formatWibDateTime(item.reviewed_at),
    Catatan_Review: item.review_notes ?? '-',
  }));

  const wsDetails = XLSX.utils.json_to_sheet(detailRows);
  wsDetails['!cols'] = [
    { wch: 20 },
    { wch: 12 },
    { wch: 14 },
    { wch: 16 },
    { wch: 18 },
    { wch: 24 },
    { wch: 28 },
    { wch: 20 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 20 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Log Audit');

  XLSX.writeFile(wb, `log-audit-pengecualian-${billingMonth}.xlsx`);
}
