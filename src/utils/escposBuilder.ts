import type {
  EntrySource,
  PaymentMethod,
  PrinterPaperWidth,
  TicketBarcodeMode,
} from '../types/domain';

export type ReceiptType = 'ENTRY' | 'EXIT';

export interface EscPosTicketPayload {
  ticketNumber: string;
  plateNumber?: string | null;
  vehicleName?: string | null;
  entryTimeFormatted: string;
  amount: number;
  entrySource?: EntrySource;
  isGeneralDispenser?: boolean;
  lostTicketFine?: number;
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
  barcodeMode?: TicketBarcodeMode;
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
export const ESC_POS_QR_MODEL_2 = [
  0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00,
] as const;
export const ESC_POS_QR_EC_MEDIUM = [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31] as const;
export const ESC_POS_QR_PRINT = [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30] as const;
export const ESC_POS_CODE128_HEIGHT = [0x1d, 0x68, 0x50] as const;
export const ESC_POS_CODE128_WIDTH = [0x1d, 0x77, 0x02] as const;
export const ESC_POS_CODE128_HRI_NONE = [0x1d, 0x48, 0x00] as const;

/**
 * Builds native ESC/POS GS k 73 Code 128 (Set B) command bytes.
 */
export function buildEscPosCode128Bytes(data: string): Uint8Array {
  const normalizedData = sanitizeAscii(data) || '000000';
  const encoded = new TextEncoder().encode(normalizedData);
  const payloadBytes = encoded.length > 253 ? encoded.slice(0, 253) : encoded;
  const commandHeader = [
    0x1d,
    0x6b,
    0x49,
    payloadBytes.length + 2,
    0x7b,
    0x42,
  ] as const;

  const totalLength =
    ESC_POS_CODE128_HEIGHT.length +
    ESC_POS_CODE128_WIDTH.length +
    ESC_POS_CODE128_HRI_NONE.length +
    commandHeader.length +
    payloadBytes.length;

  const result = new Uint8Array(totalLength);
  let offset = 0;

  result.set(ESC_POS_CODE128_HEIGHT, offset);
  offset += ESC_POS_CODE128_HEIGHT.length;

  result.set(ESC_POS_CODE128_WIDTH, offset);
  offset += ESC_POS_CODE128_WIDTH.length;

  result.set(ESC_POS_CODE128_HRI_NONE, offset);
  offset += ESC_POS_CODE128_HRI_NONE.length;

  result.set(commandHeader, offset);
  offset += commandHeader.length;

  result.set(payloadBytes, offset);

  return result;
}

/**
 * Builds native ESC/POS GS ( k QR Code command bytes (Model 2, moduleSize 5 for 58mm or 6 for 80mm, EC Level M).
 */
export function buildEscPosQrCodeBytes(data: string, moduleSize: 5 | 6): Uint8Array {
  const normalizedData = sanitizeAscii(data) || '000000';
  const payloadBytes = new TextEncoder().encode(normalizedData);
  const storeLength = payloadBytes.length + 3;
  const pL = storeLength & 0xff;
  const pH = (storeLength >> 8) & 0xff;

  const setModuleSize = [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize] as const;
  const storeHeader = [0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30] as const;

  const totalLength =
    ESC_POS_QR_MODEL_2.length +
    setModuleSize.length +
    ESC_POS_QR_EC_MEDIUM.length +
    storeHeader.length +
    payloadBytes.length +
    ESC_POS_QR_PRINT.length;

  const result = new Uint8Array(totalLength);
  let offset = 0;

  result.set(ESC_POS_QR_MODEL_2, offset);
  offset += ESC_POS_QR_MODEL_2.length;

  result.set(setModuleSize, offset);
  offset += setModuleSize.length;

  result.set(ESC_POS_QR_EC_MEDIUM, offset);
  offset += ESC_POS_QR_EC_MEDIUM.length;

  result.set(storeHeader, offset);
  offset += storeHeader.length;

  result.set(payloadBytes, offset);
  offset += payloadBytes.length;

  result.set(ESC_POS_QR_PRINT, offset);

  return result;
}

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
  const sanitizedTicketNumber = sanitizeAscii(ticket.ticketNumber).toUpperCase() || '000000';
  const qrModuleSize: 5 | 6 = options.paperWidth === '80mm' ? 6 : 5;
  const safePlateNumber = sanitizeAscii(ticket.plateNumber ?? '').toUpperCase();
  const safeVehicleName = sanitizeAscii(ticket.vehicleName ?? '');
  const isDispenser = ticket.entrySource === 'DISPENSER';
  const isGeneralOptionA =
    isDispenser && (ticket.isGeneralDispenser === true || safeVehicleName.length === 0);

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

  // 3. Hero Block: Nomor Karcis (Center, Bold, 3x Width & 3x Height) + Native QR Code
  pushBytes(ESC_POS_ALIGN_CENTER);
  pushLine('NO. KARCIS');
  pushBytes(ESC_POS_ALIGN_CENTER);
  pushBytes(ESC_POS_BOLD_ON);
  pushBytes(ESC_POS_TRIPLE_SIZE_ON);
  pushLine(sanitizedTicketNumber);
  pushBytes(ESC_POS_NORMAL_SIZE);
  pushBytes(ESC_POS_BOLD_OFF);
  pushBytes(ESC_POS_ALIGN_CENTER);
  const barcodeMode: TicketBarcodeMode = options.barcodeMode ?? 'qr';
  if (barcodeMode === 'code128') {
    chunks.push(buildEscPosCode128Bytes(sanitizedTicketNumber));
  } else if (barcodeMode === 'both') {
    chunks.push(buildEscPosQrCodeBytes(sanitizedTicketNumber, qrModuleSize));
    pushLine('');
    chunks.push(buildEscPosCode128Bytes(sanitizedTicketNumber));
  } else {
    chunks.push(buildEscPosQrCodeBytes(sanitizedTicketNumber, qrModuleSize));
  }
  pushLine('');
  pushLine(doubleDivider);

  // 4. Left align details (STAFF vs DISPENSER Opsi A / Opsi B)
  pushBytes(ESC_POS_ALIGN_LEFT);
  if (!isDispenser) {
    pushBytes(ESC_POS_BOLD_ON);
    pushLine(formatKeyValueLine('Plat Nomor', safePlateNumber || '-', width));
    pushBytes(ESC_POS_BOLD_OFF);
    pushLine(formatKeyValueLine('Kendaraan', safeVehicleName || '-', width));
  } else {
    if (safePlateNumber.length > 0) {
      pushBytes(ESC_POS_BOLD_ON);
      pushLine(formatKeyValueLine('Plat Nomor', safePlateNumber, width));
      pushBytes(ESC_POS_BOLD_OFF);
    }
    if (isGeneralOptionA) {
      pushLine(formatKeyValueLine('Jenis', 'Ditentukan di Keluar', width));
    } else {
      pushLine(formatKeyValueLine('Kendaraan', safeVehicleName, width));
    }
  }
  pushLine(formatKeyValueLine('Jam Masuk', ticket.entryTimeFormatted, width));

  if (ticket.exitTimeFormatted && ticket.exitTimeFormatted.trim().length > 0) {
    pushLine(formatKeyValueLine('Jam Keluar', ticket.exitTimeFormatted, width));
  }

  if (ticket.paymentMethod) {
    pushLine(formatKeyValueLine('Metode', formatPaymentMethodLabel(ticket.paymentMethod), width));
  }

  pushLine(dashedDivider);

  // 5. Blok Tarif (2-column Bold, atau catatan tarif pintu keluar untuk Dispenser Opsi A)
  if (isGeneralOptionA && !isVipTicket) {
    pushBytes(ESC_POS_ALIGN_CENTER);
    pushBytes(ESC_POS_BOLD_ON);
    for (const line of wrapTextLines('Tarif sesuai kendaraan di pintu keluar', width)) {
      pushLine(line);
    }
    pushBytes(ESC_POS_BOLD_OFF);
    pushBytes(ESC_POS_ALIGN_LEFT);
  } else {
    const tarifDisplay = isVipTicket ? 'GRATIS / VIP' : formatRupiahPlain(ticket.amount);
    pushBytes(ESC_POS_BOLD_ON);
    pushLine(formatKeyValueLine('TARIF', tarifDisplay, width));
    pushBytes(ESC_POS_BOLD_OFF);
  }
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
  if (isDispenser) {
    pushBytes(ESC_POS_BOLD_ON);
    for (const line of wrapTextLines(
      'SIMPAN KARCIS INI * KARCIS HILANG WAJIB TUNJUKKAN STNK',
      width
    )) {
      pushLine(line);
    }
    if (
      typeof ticket.lostTicketFine === 'number' &&
      Number.isFinite(ticket.lostTicketFine) &&
      ticket.lostTicketFine > 0
    ) {
      for (const line of wrapTextLines(
        `DENDA KARCIS HILANG: ${formatRupiahPlain(ticket.lostTicketFine)}`,
        width
      )) {
        pushLine(line);
      }
    }
    pushBytes(ESC_POS_BOLD_OFF);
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
