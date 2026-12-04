import type { PrinterPaperWidth, ThermalPrinterConfig } from '../types/domain';

export interface PrintableTicketData {
  ticketNumber: string;
  plateNumber: string;
  vehicleName: string;
  entryTimeFormatted: string;
  amount: number;
}

const ESC = 0x1b;
const GS = 0x1d;

function getLineWidth(paperWidth: PrinterPaperWidth): number {
  return paperWidth === '80mm' ? 48 : 32;
}

function formatKeyValueLine(label: string, value: string, width: number): string {
  const spaceCount = Math.max(1, width - label.length - value.length);
  return `${label}${' '.repeat(spaceCount)}${value}`;
}

export function formatRupiahPlain(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

export function buildEscPosTicketBytes(
  ticket: PrintableTicketData,
  config: ThermalPrinterConfig
): Uint8Array {
  const encoder = new TextEncoder();
  const width = getLineWidth(config.paperWidth);
  const divider = '-'.repeat(width);

  const chunks: Uint8Array[] = [];
  const pushBytes = (bytes: readonly number[]): void => {
    chunks.push(new Uint8Array(bytes));
  };
  const pushText = (text: string): void => {
    chunks.push(encoder.encode(`${text}\n`));
  };

  // Initialize printer
  pushBytes([ESC, 0x40]);

  // Align center & Bold header
  pushBytes([ESC, 0x61, 0x01]);
  pushBytes([ESC, 0x45, 0x01]);
  pushText((config.venueName || 'WISATA ALAM TELAGA BIRU').toUpperCase());
  pushBytes([ESC, 0x45, 0x00]);
  pushText('KARCIS PARKIR RESMI');
  pushText(divider);

  // Align left details
  pushBytes([ESC, 0x61, 0x00]);
  pushText(formatKeyValueLine('No. Karcis', ticket.ticketNumber, width));
  pushBytes([ESC, 0x45, 0x01]);
  pushText(formatKeyValueLine('Plat Nomor', ticket.plateNumber.toUpperCase(), width));
  pushBytes([ESC, 0x45, 0x00]);
  pushText(formatKeyValueLine('Kendaraan', ticket.vehicleName, width));
  pushText(formatKeyValueLine('Jam Masuk', ticket.entryTimeFormatted, width));
  pushText(divider);
  pushBytes([ESC, 0x45, 0x01]);
  pushText(formatKeyValueLine('TARIF FLAT', formatRupiahPlain(ticket.amount), width));
  pushBytes([ESC, 0x45, 0x00]);
  pushText(divider);

  // Footer centered
  pushBytes([ESC, 0x61, 0x01]);
  pushText(config.footerMessage || 'Terima kasih atas kunjungan Anda.');
  pushText('');
  pushText('');

  // Feed and partial cut
  pushBytes([ESC, 0x64, 0x03]);
  pushBytes([GS, 0x56, 0x42, 0x00]);

  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  return combined;
}
