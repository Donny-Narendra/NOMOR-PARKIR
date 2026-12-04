import type { DashboardReportResponse, ParkingTransaction } from '../types/domain';

function escapeCsvCell(value: string): string {
  const needsQuotes = /[",\n\r]/.test(value);
  const escaped = value.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

function formatDateTime(iso: string | null): string {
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
  })}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function paymentLabel(tx: ParkingTransaction): string {
  if (tx.payment_method === 'CASH') return 'Tunai';
  if (tx.payment_method === 'QRIS') return 'QRIS Statis';
  if (tx.payment_method === 'VIP') return 'Gratis / VIP';
  return 'Sedang Parkir';
}

export function exportTransactionsToCsv(
  transactions: readonly ParkingTransaction[],
  billingMonth: string
): void {
  const headers = [
    'No. Karcis',
    'Waktu Masuk',
    'Waktu Keluar',
    'Plat Nomor',
    'Jenis Kendaraan',
    'Metode Bayar',
    'Nominal (Rp)',
    'Keterangan VIP',
  ];

  const rows = transactions.map((tx) =>
    [
      tx.ticket_number,
      formatDateTime(tx.entry_time),
      formatDateTime(tx.exit_time),
      tx.plate_number,
      tx.vehicle_name,
      paymentLabel(tx),
      String(tx.amount),
      tx.vip_reason ?? '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csvContent = `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `nomor-parkir-laporan-${billingMonth}.csv`);
}

export function exportTransactionsToExcel(report: DashboardReportResponse): void {
  const rowsHtml = report.transactions.items
    .map(
      (tx) => `<tr>
        <td>${escapeHtml(tx.ticket_number)}</td>
        <td>${escapeHtml(formatDateTime(tx.entry_time))}</td>
        <td>${escapeHtml(formatDateTime(tx.exit_time))}</td>
        <td>${escapeHtml(tx.plate_number)}</td>
        <td>${escapeHtml(tx.vehicle_name)}</td>
        <td>${escapeHtml(paymentLabel(tx))}</td>
        <td>${tx.amount}</td>
        <td>${escapeHtml(tx.vip_reason ?? '')}</td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" lang="id">
<head><meta charset="utf-8" /></head>
<body>
  <h3>NOMOR-PARKIR — Laporan Parkir (${escapeHtml(report.billingMonth)})</h3>
  <table border="1" cellspacing="0" cellpadding="4">
    <tr><th>Total Pendapatan Kumulatif</th><td>${report.kpis.cumulativeRevenue}</td></tr>
    <tr><th>Pendapatan Bulan Ini</th><td>${report.kpis.currentMonthRevenue}</td></tr>
    <tr><th>Tunai Bulan Ini</th><td>${report.kpis.currentMonthCash}</td></tr>
    <tr><th>QRIS Bulan Ini</th><td>${report.kpis.currentMonthQris}</td></tr>
    <tr><th>Total Kendaraan Bulan Ini</th><td>${report.kpis.currentMonthVehicles}</td></tr>
    <tr><th>Karcis Gratis / VIP</th><td>${report.kpis.currentMonthVipCount}</td></tr>
  </table>
  <br />
  <table border="1" cellspacing="0" cellpadding="4">
    <thead>
      <tr>
        <th>No. Karcis</th>
        <th>Waktu Masuk</th>
        <th>Waktu Keluar</th>
        <th>Plat Nomor</th>
        <th>Jenis Kendaraan</th>
        <th>Metode Bayar</th>
        <th>Nominal (Rp)</th>
        <th>Keterangan VIP</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

  const blob = new Blob([`\uFEFF${html}`], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  });
  triggerDownload(blob, `nomor-parkir-laporan-${report.billingMonth}.xls`);
}

export function exportReportToPdf(report: DashboardReportResponse): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  const rowsHtml = report.transactions.items
    .map(
      (tx) => `<tr>
        <td>${escapeHtml(tx.ticket_number)}</td>
        <td>${escapeHtml(formatDateTime(tx.entry_time))}</td>
        <td>${escapeHtml(formatDateTime(tx.exit_time))}</td>
        <td><strong>${escapeHtml(tx.plate_number)}</strong></td>
        <td>${escapeHtml(tx.vehicle_name)}</td>
        <td>${escapeHtml(paymentLabel(tx))}</td>
        <td style="text-align:right;font-family:monospace;">${escapeHtml(formatRupiah(tx.amount))}</td>
        <td>${escapeHtml(tx.vip_reason ?? '-')}</td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Laporan Keuangan NOMOR-PARKIR (${escapeHtml(report.billingMonth)})</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: Inter, Arial, sans-serif; color: #0F172A; font-size: 11px; }
    h1 { margin: 0 0 4px 0; font-size: 18px; }
    .sub { color: #475569; margin-bottom: 14px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
    .kpi { border: 1px solid #CBD5E1; border-radius: 6px; padding: 10px; }
    .kpi-label { font-size: 10px; color: #475569; text-transform: uppercase; }
    .kpi-val { font-size: 15px; font-weight: 700; font-family: monospace; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #CBD5E1; padding: 6px 8px; text-align: left; }
    th { background: #F8FAFC; font-size: 10px; text-transform: uppercase; }
  </style>
</head>
<body>
  <h1>NOMOR-PARKIR — Laporan Keuangan &amp; Operasional (${escapeHtml(report.billingMonth)})</h1>
  <div class="sub">Dicetak pada ${escapeHtml(new Date().toLocaleString('id-ID'))} WIB</div>
  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-label">Pendapatan Kumulatif</div><div class="kpi-val">${escapeHtml(formatRupiah(report.kpis.cumulativeRevenue))}</div></div>
    <div class="kpi"><div class="kpi-label">Pendapatan Bulan Ini</div><div class="kpi-val">${escapeHtml(formatRupiah(report.kpis.currentMonthRevenue))}</div></div>
    <div class="kpi"><div class="kpi-label">Total Kendaraan</div><div class="kpi-val">${report.kpis.currentMonthVehicles} Unit</div></div>
    <div class="kpi"><div class="kpi-label">Karcis Gratis / VIP</div><div class="kpi-val">${report.kpis.currentMonthVipCount} Karcis</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>No. Karcis</th>
        <th>Waktu Masuk</th>
        <th>Waktu Keluar</th>
        <th>Plat Nomor</th>
        <th>Jenis</th>
        <th>Metode Bayar</th>
        <th style="text-align:right;">Nominal</th>
        <th>Keterangan VIP</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

  doc.open();
  doc.write(html);
  doc.close();
  iframe.contentWindow.focus();
  iframe.contentWindow.print();

  window.setTimeout(() => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }, 1500);
}
