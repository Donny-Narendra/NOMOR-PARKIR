import type { ThermalPrinterConfig } from '../types/domain';
import { buildEscPosTicket, type EscPosTicketPayload } from './escposBuilder';

export interface RawBtPrintResult {
  ok: boolean;
  isAndroid: boolean;
  message: string;
  byteLength?: number;
  uri?: string;
}

const BASE64_CHUNK_SIZE = 0x8000;

/**
 * Safely encodes an arbitrary-length Uint8Array to Base64 without stack overflow (RangeError).
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];

  for (let start = 0; start < bytes.length; start += BASE64_CHUNK_SIZE) {
    const end = Math.min(start + BASE64_CHUNK_SIZE, bytes.length);
    let chunkStr = '';
    for (let i = start; i < end; i += 1) {
      const byte = bytes[i];
      if (byte !== undefined) {
        chunkStr += String.fromCharCode(byte);
      }
    }
    parts.push(chunkStr);
  }

  return btoa(parts.join(''));
}

export function buildRawBtUri(bytes: Uint8Array): string {
  return `rawbt:base64,${uint8ArrayToBase64(bytes)}`;
}

export function isAndroidDevice(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return /Android/i.test(ua);
}

export function triggerRawBtUri(uri: string): void {
  if (typeof document !== 'undefined' && document.body) {
    try {
      const anchor = document.createElement('a');
      anchor.href = uri;
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      return;
    } catch {
      // Fallback to direct location navigation below
    }
  }

  if (typeof window !== 'undefined') {
    window.location.href = uri;
  }
}

export function printViaRawBT(
  ticket: EscPosTicketPayload,
  config: ThermalPrinterConfig
): RawBtPrintResult {
  const bytes = buildEscPosTicket(ticket, {
    paperWidth: config.paperWidth,
    venueName: config.venueName,
    footerMessage: config.footerMessage,
  });
  const uri = buildRawBtUri(bytes);

  if (!isAndroidDevice()) {
    return {
      ok: false,
      isAndroid: false,
      byteLength: bytes.length,
      message:
        'Mode Bluetooth Android (RawBT) hanya didukung di HP Android dengan aplikasi RawBT terpasang. Di PC/iOS, gunakan mode WebUSB atau Browser Print.',
    };
  }

  triggerRawBtUri(uri);

  return {
    ok: true,
    isAndroid: true,
    byteLength: bytes.length,
    uri,
    message: `Struk ${ticket.ticketNumber} (${config.paperWidth}) dikirim ke aplikasi RawBT.`,
  };
}
