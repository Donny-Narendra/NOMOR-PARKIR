import * as XLSX from 'xlsx';
import type {
  ExportMonthResponse,
  ParkingStatus,
  PaymentMethod,
} from '../types/domain';

type SheetCellValue = string | number;

function formatDateTimeId(iso: string | null): string {
  if (!iso) {
    return '-';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const datePart = date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const timePart = date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  return `${datePart} ${timePart}`;
}

function formatStatusLabel(status: ParkingStatus): string {
  switch (status) {
    case 'COMPLETED':
      return 'Selesai';
    case 'CANCELLED':
      return 'Dibatalkan';
    case 'PARKED':
      return 'Sedang Parkir';
  }
}

function formatPaymentMethodLabel(method: PaymentMethod | null): string {
  switch (method) {
    case 'CASH':
      return 'Tunai';
    case 'QRIS':
      return 'QRIS';
    case 'VIP':
      return 'VIP / Gratis';
    default:
      return '-';
  }
}

function computeAutoFitColumns(rows: readonly (readonly SheetCellValue[])[]): XLSX.ColInfo[] {
  const columnCount = rows.reduce((maxCols, row) => Math.max(maxCols, row.length), 0);
  const widths: XLSX.ColInfo[] = [];

  for (let colIdx = 0; colIdx < columnCount; colIdx += 1) {
    let maxLen = 10;
    for (const row of rows) {
      const cell = row[colIdx];
      if (cell === undefined) {
        continue;
      }
      const displayLen =
        typeof cell === 'number' ? cell.toLocaleString('id-ID').length + 2 : String(cell).length;
      if (displayLen > maxLen) {
        maxLen = displayLen;
      }
    }
    widths.push({ wch: Math.min(Math.max(maxLen + 3, 12), 48) });
  }

  return widths;
}

export function getMonthBackupFilename(billingMonth: string): string {
  return `backup-nomor-parkir-${billingMonth}.xlsx`;
}

export function buildMonthBackupWorkbook(data: ExportMonthResponse): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Rangkuman Bulanan
  const summaryHeaders: SheetCellValue[] = [
    'Jenis Kendaraan',
    'Total Unit',
    'Tunai Unit',
    'Tunai Rp',
    'QRIS Unit',
    'QRIS Rp',
    'VIP Unit',
    'Total Pendapatan Rp',
  ];

  let sumTotalVehicles = 0;
  let sumCashCount = 0;
  let sumCashAmount = 0;
  let sumQrisCount = 0;
  let sumQrisAmount = 0;
  let sumVipCount = 0;
  let sumTotalRevenue = 0;

  const summaryRows: SheetCellValue[][] = [summaryHeaders];

  for (const item of data.summaries) {
    const totalVehicles = Number(item.total_vehicles) || 0;
    const cashCount = Number(item.total_cash_count) || 0;
    const cashAmount = Number(item.total_cash_amount) || 0;
    const qrisCount = Number(item.total_qris_count) || 0;
    const qrisAmount = Number(item.total_qris_amount) || 0;
    const vipCount = Number(item.total_vip_count) || 0;
    const totalRevenue = cashAmount + qrisAmount;

    sumTotalVehicles += totalVehicles;
    sumCashCount += cashCount;
    sumCashAmount += cashAmount;
    sumQrisCount += qrisCount;
    sumQrisAmount += qrisAmount;
    sumVipCount += vipCount;
    sumTotalRevenue += totalRevenue;

    summaryRows.push([
      item.vehicle_name,
      totalVehicles,
      cashCount,
      cashAmount,
      qrisCount,
      qrisAmount,
      vipCount,
      totalRevenue,
    ]);
  }

  summaryRows.push([
    'Total',
    sumTotalVehicles,
    sumCashCount,
    sumCashAmount,
    sumQrisCount,
    sumQrisAmount,
    sumVipCount,
    sumTotalRevenue,
  ]);

  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = computeAutoFitColumns(summaryRows);
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Rangkuman Bulanan');

  // Sheet 2: Rincian Transaksi
  const detailHeaders: SheetCellValue[] = [
    'No. Karcis',
    'Plat Nomor',
    'Jenis Kendaraan',
    'Waktu Masuk',
    'Waktu Keluar',
    'Status',
    'Metode Bayar',
    'Nominal (Rp)',
    'VIP',
    'Alasan VIP',
    'ID Shift Masuk',
    'ID Shift Keluar',
  ];

  const detailRows: SheetCellValue[][] = [detailHeaders];

  for (const row of data.rows) {
    detailRows.push([
      row.ticket_number,
      row.plate_number ?? '-',
      row.vehicle_name ?? 'Ditentukan di Keluar',
      formatDateTimeId(row.entry_time),
      formatDateTimeId(row.exit_time),
      formatStatusLabel(row.status),
      formatPaymentMethodLabel(row.payment_method),
      Number(row.amount) || 0,
      row.is_vip === 1 ? 'Ya' : 'Tidak',
      row.vip_reason ?? '',
      Number(row.entry_shift_id) || 0,
      row.exit_shift_id !== null ? Number(row.exit_shift_id) || 0 : '',
    ]);
  }

  const detailSheet = XLSX.utils.aoa_to_sheet(detailRows);
  detailSheet['!cols'] = computeAutoFitColumns(detailRows);
  XLSX.utils.book_append_sheet(workbook, detailSheet, 'Rincian Transaksi');

  return workbook;
}

export function exportMonthBackupXlsx(data: ExportMonthResponse): string {
  if (!data.billing_month || !Array.isArray(data.rows) || !Array.isArray(data.summaries)) {
    throw new Error('Data backup bulan tidak valid.');
  }

  const filename = getMonthBackupFilename(data.billing_month);
  const workbook = buildMonthBackupWorkbook(data);
  const rawBuffer = XLSX.write(workbook, {
    bookType: 'xlsx',
    type: 'array',
  }) as ArrayBuffer;

  const bytes = new Uint8Array(rawBuffer);
  if (bytes.byteLength === 0) {
    throw new Error('File Excel (.xlsx) kosong dan gagal dibuat.');
  }

  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}
