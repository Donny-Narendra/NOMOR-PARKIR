'use strict';

/**
 * Single source of truth for ESC/POS byte generation across all printer
 * transports (USB Windows spooler, LAN TCP 9100, and TCP 9100 Simulator).
 */

const ESC_INIT = Buffer.from([0x1b, 0x40]);
const ALIGN_LEFT = Buffer.from([0x1b, 0x61, 0x00]);
const ALIGN_CENTER = Buffer.from([0x1b, 0x61, 0x01]);
const BOLD_ON = Buffer.from([0x1b, 0x45, 0x01]);
const BOLD_OFF = Buffer.from([0x1b, 0x45, 0x00]);
const SIZE_NORMAL = Buffer.from([0x1d, 0x21, 0x00]);
const SIZE_DOUBLE = Buffer.from([0x1d, 0x21, 0x11]);
const SIZE_HERO = Buffer.from([0x1d, 0x21, 0x22]);
const FEED_4 = Buffer.from([0x1b, 0x64, 0x04]);
const AUTO_CUTTER = Buffer.from([0x1d, 0x56, 0x42, 0x00]);

const QR_MODEL_2 = Buffer.from([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]);
const QR_EC_MEDIUM = Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]);
const QR_PRINT = Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]);

const ESC_POS = Object.freeze({
  ESC_INIT,
  ALIGN_LEFT,
  ALIGN_CENTER,
  BOLD_ON,
  BOLD_OFF,
  SIZE_NORMAL,
  SIZE_DOUBLE,
  SIZE_HERO,
  FEED_4,
  AUTO_CUTTER,
  QR_MODEL_2,
  QR_EC_MEDIUM,
  QR_PRINT,
});

const DOUBLE_DIVIDER = '='.repeat(32);
const DASH_DIVIDER = '-'.repeat(32);
const BASE64_REGEX = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Strips non-ASCII characters so standard thermal printers never render garbled CJK bytes.
 * @param {unknown} text
 * @returns {string}
 */
function sanitizeAscii(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Formats a numeric Rupiah amount using pure ASCII dot separators (e.g. "Rp 10.000").
 * @param {unknown} amount
 * @returns {string}
 */
function formatRupiah(amount) {
  const numeric = Number(amount);
  const safe = Number.isFinite(numeric) ? Math.max(0, Math.round(numeric)) : 0;
  const formatted = String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `Rp ${formatted}`;
}

/**
 * Formats a Date or ISO timestamp into "DD/MM/YY HH.mm WIB" (Asia/Jakarta, UTC+7).
 * Non-ISO preformatted strings are sanitized and returned as-is.
 * @param {Date|string|number|null|undefined} input
 * @returns {string}
 */
function formatEntryTimeWib(input) {
  let dateObj;

  if (input === null || input === undefined || input === '') {
    dateObj = new Date();
  } else if (input instanceof Date) {
    dateObj = Number.isFinite(input.getTime()) ? input : new Date();
  } else if (typeof input === 'number') {
    dateObj = Number.isFinite(input) ? new Date(input) : new Date();
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) {
      dateObj = new Date();
    } else if (ISO_TIMESTAMP_REGEX.test(trimmed)) {
      const parsed = Date.parse(trimmed);
      if (!Number.isFinite(parsed)) {
        return sanitizeAscii(trimmed);
      }
      dateObj = new Date(parsed);
    } else {
      return sanitizeAscii(trimmed);
    }
  } else {
    dateObj = new Date();
  }

  const wib = new Date(dateObj.getTime() + WIB_OFFSET_MS);
  const dd = String(wib.getUTCDate()).padStart(2, '0');
  const mm = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const yy = String(wib.getUTCFullYear() % 100).padStart(2, '0');
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const min = String(wib.getUTCMinutes()).padStart(2, '0');

  return `${dd}/${mm}/${yy} ${hh}.${min} WIB`;
}

/**
 * Encodes an ASCII line with trailing LF.
 * @param {string} line
 * @returns {Buffer}
 */
function asciiLine(line) {
  return Buffer.from(`${sanitizeAscii(line)}\n`, 'ascii');
}

/**
 * Builds native ESC/POS GS ( k QR Code commands (Model 2, default module size 6, EC Level M).
 * @param {unknown} data
 * @param {number} [moduleSize=6]
 * @returns {Buffer}
 */
function buildQrCodeBuffer(data, moduleSize = 6) {
  const normalizedData = sanitizeAscii(data) || '000000';
  const payloadBytes = Buffer.from(normalizedData, 'ascii');
  const safeModuleSize =
    Number.isInteger(moduleSize) && moduleSize >= 1 && moduleSize <= 16 ? moduleSize : 6;

  const storeLen = payloadBytes.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;

  const setModuleSize = Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, safeModuleSize]);
  const storeHeader = Buffer.from([0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]);

  return Buffer.concat([
    QR_MODEL_2,
    setModuleSize,
    QR_EC_MEDIUM,
    storeHeader,
    payloadBytes,
    QR_PRINT,
  ]);
}

/**
 * Decodes and strictly validates a raw ESC/POS Base64 string.
 * @param {string} rawBase64
 * @returns {Buffer}
 */
function decodeRawEscPosBase64(rawBase64) {
  const cleaned = rawBase64.replace(/\s+/g, '');
  if (!cleaned || !BASE64_REGEX.test(cleaned)) {
    throw new Error('Invalid rawEscPosBase64: input is not valid Base64');
  }

  const decoded = Buffer.from(cleaned, 'base64');
  if (decoded.length === 0) {
    throw new Error('Invalid rawEscPosBase64: decoded buffer is empty');
  }

  return decoded;
}

/**
 * Builds an ESC/POS byte buffer either from rawEscPosBase64 passthrough
 * or from a parking ticket payload object.
 * @param {object} payload
 * @param {object} [defaults={}]
 * @returns {Buffer}
 */
function buildTicketBuffer(payload, defaults = {}) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const opts = defaults && typeof defaults === 'object' ? defaults : {};

  // Path A: Raw ESC/POS Base64 passthrough without modification
  if (typeof data.rawEscPosBase64 === 'string' && data.rawEscPosBase64.trim().length > 0) {
    return decodeRawEscPosBase64(data.rawEscPosBase64);
  }

  // Path B: Construct full parking entry ticket buffer
  const ticketNumber = sanitizeAscii(data.ticket_number).toUpperCase() || '000000';
  const siteName = (
    sanitizeAscii(data.site_name) ||
    sanitizeAscii(opts.siteName) ||
    'PARKIR WISATA'
  ).toUpperCase();
  const entryTime = formatEntryTimeWib(data.entry_time);
  const vehicleName = sanitizeAscii(data.vehicle_name) || 'Ditentukan di Keluar';
  const rateText = sanitizeAscii(data.rate_text) || 'Tarif sesuai jenis kendaraan di keluar';

  const hasPayloadFine =
    data.lost_ticket_fine !== undefined &&
    data.lost_ticket_fine !== null &&
    data.lost_ticket_fine !== '';
  const rawFine = hasPayloadFine ? Number(data.lost_ticket_fine) : Number(opts.lostTicketFine);
  const lostTicketFine = Number.isFinite(rawFine) && rawFine > 0 ? Math.round(rawFine) : 0;

  const chunks = [
    // 1. Initialize & center align
    ESC_INIT,
    ALIGN_CENTER,

    // 2. Venue header (double width+height, bold) + subtitle + divider
    SIZE_DOUBLE,
    BOLD_ON,
    asciiLine(siteName),
    SIZE_NORMAL,
    BOLD_OFF,
    asciiLine('KARCIS PARKIR MASUK'),
    asciiLine(DOUBLE_DIVIDER),

    // 3. Hero Block: 6-digit ticket number (3x3, bold)
    asciiLine('NO. KARCIS'),
    SIZE_HERO,
    BOLD_ON,
    asciiLine(ticketNumber),
    SIZE_NORMAL,
    BOLD_OFF,

    // 4. Native QR Code (Model 2, module size 6, EC-M) + newline + divider
    buildQrCodeBuffer(ticketNumber, 6),
    Buffer.from('\n', 'ascii'),
    asciiLine(DOUBLE_DIVIDER),

    // 5. Ticket details (left aligned) + dashed divider
    ALIGN_LEFT,
    asciiLine(`Masuk: ${entryTime}`),
    asciiLine(`Jenis: ${vehicleName}`),
    asciiLine(`Tarif: ${rateText}`),
    asciiLine(DASH_DIVIDER),

    // 6. Warning footer (center, bold) + optional lost-ticket fine
    ALIGN_CENTER,
    BOLD_ON,
    asciiLine('SIMPAN KARCIS INI'),
    asciiLine('KARCIS HILANG WAJIB TUNJUKKAN STNK'),
  ];

  if (lostTicketFine > 0) {
    chunks.push(asciiLine(`DENDA KARCIS HILANG: ${formatRupiah(lostTicketFine)}`));
  }

  chunks.push(
    BOLD_OFF,
    // 7. Feed 4 lines + Auto-Cutter (GS V 66 0)
    FEED_4,
    AUTO_CUTTER
  );

  return Buffer.concat(chunks);
}

module.exports = {
  buildTicketBuffer,
  buildQrCodeBuffer,
  formatEntryTimeWib,
  formatRupiah,
  sanitizeAscii,
  ESC_POS,
};
