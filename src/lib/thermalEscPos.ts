import type { ThermalPrinterConfig } from '../types/domain';
import {
  buildEscPosQrCodeBytes,
  buildEscPosTicket,
  formatRupiahPlain,
  type EscPosBuilderOptions,
  type EscPosTicketPayload,
  type ReceiptType,
} from '../utils/escposBuilder';

export type PrintableTicketData = EscPosTicketPayload;
export type { EscPosBuilderOptions, EscPosTicketPayload, ReceiptType };
export { buildEscPosQrCodeBytes, formatRupiahPlain };

export function buildEscPosTicketBytes(
  ticket: PrintableTicketData,
  config: ThermalPrinterConfig
): Uint8Array {
  return buildEscPosTicket(ticket, {
    paperWidth: config.paperWidth,
    venueName: config.venueName,
    footerMessage: config.footerMessage,
  });
}
