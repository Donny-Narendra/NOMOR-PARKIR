import type { PaymentMethod, PrinterPaperWidth } from '../types/domain';

export type ReceiptType = 'ENTRY' | 'EXIT';

export interface EscPosTicketPayload {
  ticketNumber: string;
  plateNumber: string;
  vehicleName: string;
  entryTimeFormatted: string;
  amount: number;
  exitTimeFormatted?: string | null;
  paymentMethod?: PaymentMethod | null;
  isVip?: boolean;
  vipReason?: string | null;
  receiptType?: ReceiptType;
  isReprint?: boolean;
  reprintTime?: string;
}

export interface EscPosBuilderOptions {
  paperWidth: PrinterPaperWidth;
  venueName: string;
  footerMessage: string;
}

export const ESC_POS_INIT = [0x1b, 0x40] as const;
export const ESC_POS_ALIGN_LEFT = [0x1b, 0x61, 0x00] as const;
export const ESC_POS_ALIGN_CENTER = [0x1b, 0x61, 0x01] as const;
export const ESC_POS_BOLD_ON = [0x1b, 0x45, 0x01] as const;
export const ESC_POS_BOLD_OFF = [0x1b, 0x45, 0x00] as const;
export const ESC_POS_DOUBLE_HEIGHT_ON = [0x1d, 0x21, 0x01] as const;
export const ESC_POS_TRIPLE_SIZE_ON = [0x1d, 0x21, 0x22] as const;
export const ESC_POS_NORMAL_SIZE = [0x1d, 0x21, 0x00] as const;
export const ESC_POS_FEED_LINES = [0x1b, 0x64, 0x04] as const;
export const ESC_POS_PARTIAL_CUT = [0x1d, 0x56, 0x41, 0x03] as const;

export function getPaperCharWidth(paperWidth: PrinterPaperWidth): 32 | 48 {
  return paperWidth === '80mm' ? 48 : 32;
}

export function formatRupiahPlain(amount: number): string {
  return `Rp ${Math.max(0, Math.round(amount)).toLocaleString('id-ID')}`;
}

function sanitizeAscii(text: string): string {
  return text
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrapTextLines(text: string, maxWidth: number): string[] {
  const clean = sanitizeAscii(text);
  if (!clean) return [];

  const words = clean.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    if (word.length > maxWidth) {
      if (currentLine) {
        lines.push(currentLine);
        currentLine = '';
      }
      for (let idx = 0; idx < word.length; idx += maxWidth) {
        lines.push(word.slice(idx, idx + maxWidth));
      }
      continue;
    }

    if (!currentLine) {
      currentLine = word;
    } else if (currentLine.length + 1 + word.length <= maxWidth) {
      currentLine = `${currentLine} ${word}`;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  }

  if (currentLine) {
    lines.push(currentLine);
  }
  return lines;
}

function formatKeyValueLine(label: string, value: string, width: number): string {
  const cleanLabel = sanitizeAscii(label);
  const cleanValue = sanitizeAscii(value);
  const minGap = 1;
  const maxValueLen = Math.max(1, width - cleanLabel.length - minGap);
  const fittedValue =
    cleanValue.length > maxValueLen ? cleanValue.slice(0, maxValueLen) : cleanValue;
  const spaceCount = Math.max(minGap, width - cleanLabel.length - fittedValue.length);
  return `${cleanLabel}${' '.repeat(spaceCount)}${fittedValue}`;
}

function formatPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'CASH':
      return 'Tunai';
    case 'QRIS':
      return 'QRIS Statis';
    case 'VIP':
      return 'Gratis / VIP';
  }
}

/**
 * Pure ESC/POS byte builder generating standard 58mm (32 cols) or 80mm (48 cols) commands.
 */
export function buildEscPosTicket(
  ticket: EscPosTicketPayload,
  options: EscPosBuilderOptions
): Uint8Array {
  const encoder = new TextEncoder();
  const width = getPaperCharWidth(options.paperWidth);
  const doubleDivider = '='.repeat(width);
  const dashedDivider = '-'.repeat(width);
  const chunks: Uint8Array[] = [];

  const pushBytes = (bytes: readonly number[]): void => {
    chunks.push(new Uint8Array(bytes));
  };

  const pushLine = (line: string): void => {
    chunks.push(encoder.encode(`${line}\n`));
  };

  const venueName = (options.venueName.trim() || 'WISATA ALAM TELAGA BIRU').toUpperCase();
  const subtitle = ticket.receiptType === 'EXIT' ? 'STRUK KELUAR PARKIR' : 'KARCIS PARKIR RESMI';
  const footerText = options.footerMessage.trim() || 'Terima kasih atas kunjungan Anda.';
  const isVipTicket = Boolean(ticket.isVip || ticket.paymentMethod === 'VIP');

  // 1. Init printer
  pushBytes(ESC_POS_INIT);

  // 2. Center align Header (Venue Name & Subtitle)
  pushBytes(ESC_POS_ALIGN_CENTER);
  pushBytes(ESC_POS_BOLD_ON);
  for (const line of wrapTextLines(venueName, width)) {
    pushLine(line);
  }
  pushBytes(ESC_POS_BOLD_OFF);
  pushLine(subtitle);
  if (ticket.isReprint === true) {
    pushBytes(ESC_POS_ALIGN_CENTER);
    pushBytes(ESC_POS_BOLD_ON);
    for (const line of wrapTextLines('*** [CETAK ULANG / DUPLIKAT] ***', width)) {
      pushLine(line);
    }
    pushBytes(ESC_POS_BOLD_OFF);
  }
  pushLine(doubleDivider);

  // 3. Hero Block: Nomor Karcis (Center, Bold, 3x Width & 3x Height)
  pushBytes(ESC_POS_ALIGN_CENTER);
  pushLine('NO. KARCIS');
  pushBytes(ESC_POS_ALIGN_CENTER);
  pushBytes(ESC_POS_BOLD_ON);
  pushBytes(ESC_POS_TRIPLE_SIZE_ON);
  pushLine(sanitizeAscii(ticket.ticketNumber).toUpperCase());
  pushBytes(ESC_POS_NORMAL_SIZE);
  pushBytes(ESC_POS_BOLD_OFF);
  pushLine(doubleDivider);

  // 4. Left align details (2-column: Plat Nomor, Kendaraan, Jam Masuk, optional Exit/Payment)
  pushBytes(ESC_POS_ALIGN_LEFT);
  pushBytes(ESC_POS_BOLD_ON);
  pushLine(formatKeyValueLine('Plat Nomor', ticket.plateNumber.toUpperCase(), width));
  pushBytes(ESC_POS_BOLD_OFF);
  pushLine(formatKeyValueLine('Kendaraan', ticket.vehicleName, width));
  pushLine(formatKeyValueLine('Jam Masuk', ticket.entryTimeFormatted, width));

  if (ticket.exitTimeFormatted && ticket.exitTimeFormatted.trim().length > 0) {
    pushLine(formatKeyValueLine('Jam Keluar', ticket.exitTimeFormatted, width));
  }

  if (ticket.paymentMethod) {
    pushLine(formatKeyValueLine('Metode', formatPaymentMethodLabel(ticket.paymentMethod), width));
  }

  pushLine(dashedDivider);

  // 5. Blok Tarif (2-column, Bold)
  const tarifDisplay = isVipTicket ? 'GRATIS / VIP' : formatRupiahPlain(ticket.amount);
  pushBytes(ESC_POS_BOLD_ON);
  pushLine(formatKeyValueLine('TARIF', tarifDisplay, width));
  pushBytes(ESC_POS_BOLD_OFF);
  if (isVipTicket && ticket.vipReason && ticket.vipReason.trim().length > 0) {
    pushLine(formatKeyValueLine('Alasan VIP', ticket.vipReason.trim(), width));
  }

  pushLine(dashedDivider);

  // 6. Center align Footer
  pushBytes(ESC_POS_ALIGN_CENTER);
  if (ticket.isReprint === true && ticket.reprintTime && ticket.reprintTime.trim().length > 0) {
    for (const line of wrapTextLines(`Dicetak ulang: ${ticket.reprintTime.trim()}`, width)) {
      pushLine(line);
    }
  }
  for (const line of wrapTextLines(footerText, width)) {
    pushLine(line);
  }

  // 7. Line feed (4 lines) + Partial Cut (0x1D, 0x56, 0x41, 0x03)
  pushBytes(ESC_POS_FEED_LINES);
  pushBytes(ESC_POS_PARTIAL_CUT);

  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }

  return combined;
}
