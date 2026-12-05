export interface ShiftRecapInput {
  id: number | string;
  user_full_name: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  expected_cash: number;
  actual_cash: number | null;
  expected_qris: number;
  vip_count: number;
  status: 'OPEN' | 'CLOSED' | 'VERIFIED';
  verified_by_name: string | null;
  notes: string | null;
  cancelled_count?: number;
}

const MONTH_SHORT_ID: readonly string[] = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatDateId(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const day = pad2(date.getDate());
  const month = MONTH_SHORT_ID[date.getMonth()] ?? pad2(date.getMonth() + 1);
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

function formatTimeHm(iso: string | null): string {
  if (!iso) {
    return '-';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * Memformat bilangan bulat Rupiah secara deterministik tanpa NBSP (`\u00A0`).
 */
export function formatRupiahId(amount: number): string {
  const rounded = Math.trunc(Number.isFinite(amount) ? amount : 0);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return rounded < 0 ? `-Rp ${absFormatted}` : `Rp ${absFormatted}`;
}

function formatVarianceText(expectedCash: number, actualCash: number | null): string {
  if (actualCash === null) {
    return '-';
  }
  const diff = actualCash - expectedCash;
  if (diff === 0) {
    return 'Rp 0 (COCOK)';
  }
  if (diff < 0) {
    return `${formatRupiahId(diff)} (KURANG)`;
  }
  return `+${formatRupiahId(diff)} (LEBIH)`;
}

/**
 * Menyusun teks rekap tutup shift dalam format markdown WhatsApp (`*tebal*`).
 */
export function buildShiftRecapText(shift: ShiftRecapInput, placeName: string): string {
  const resolvedPlaceName = placeName.trim() || 'NOMOR-PARKIR';
  const openHm = formatTimeHm(shift.opened_at);
  const closeHm = formatTimeHm(shift.closed_at);
  const shiftTimeRange =
    closeHm === '-' ? `${openHm} WIB – -` : `${openHm} – ${closeHm} WIB`;
  const statusLine = shift.verified_by_name?.trim()
    ? `${shift.status} (Verifikator: ${shift.verified_by_name.trim()})`
    : shift.status;

  const actualCashText =
    shift.actual_cash !== null ? formatRupiahId(shift.actual_cash) : '-';
  const varianceText = formatVarianceText(shift.expected_cash, shift.actual_cash);
  const totalRevenue = shift.expected_cash + shift.expected_qris;
  const cancelledCount = shift.cancelled_count ?? 0;

  const lines: string[] = [
    '*REKAP TUTUP SHIFT PARKIR*',
    `*${resolvedPlaceName}*`,
    `Tanggal: ${formatDateId(shift.opened_at)}`,
    `Jam Shift: ${shiftTimeRange}`,
    `Petugas: ${shift.user_full_name}`,
    `Status: ${statusLine}`,
    '',
    '*Ringkasan Keuangan*',
    `Saldo Kas Awal: ${formatRupiahId(shift.opening_cash)}`,
    `Tunai Sistem: ${formatRupiahId(shift.expected_cash)}`,
    `Tunai Fisik: ${actualCashText}`,
    `Selisih Kas: ${varianceText}`,
    `Total QRIS Statis: ${formatRupiahId(shift.expected_qris)}`,
    `*Total Pendapatan (Tunai Sistem + QRIS): ${formatRupiahId(totalRevenue)}*`,
    '',
    '*Audit Pengecualian*',
    `Karcis VIP/Gratis: ${shift.vip_count} karcis`,
    `Karcis Dibatalkan: ${cancelledCount} karcis`,
  ];

  const trimmedNotes = shift.notes?.trim() ?? '';
  if (trimmedNotes.length > 0) {
    lines.push('', `*Catatan:* ${trimmedNotes}`);
  }

  return lines.join('\n');
}

export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function openWhatsAppRecap(text: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.open(buildWhatsAppShareUrl(text), '_blank', 'noopener,noreferrer');
}

export async function copyRecapToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback to textarea copy below
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}
