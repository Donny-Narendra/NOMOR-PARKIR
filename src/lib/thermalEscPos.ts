import type { ThermalPrinterConfig } from '../types/domain';
import {
  buildEscPosTicket,
  formatRupiahPlain,
  type EscPosTicketPayload,
} from '../utils/escposBuilder';

export type PrintableTicketData = EscPosTicketPayload;
export { formatRupiahPlain };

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
