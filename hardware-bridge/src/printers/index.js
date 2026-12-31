'use strict';

const { buildTicketBuffer } = require('../escpos');
const { sendRawToTcp } = require('./lanTransport');
const { sendRawToWindowsPrinter, listWindowsPrinters } = require('./usbWindowsTransport');

const VALID_PRINTER_MODES = Object.freeze(['usb', 'lan', 'simulator']);

/**
 * Returns a structured summary of the currently configured printer transport.
 * @param {object} config
 * @returns {{
 *   mode: string,
 *   target: string,
 *   usbPrinterName: string,
 *   lanPrinterHost: string,
 *   lanPrinterPort: number,
 *   simulatorHost: string,
 *   simulatorPort: number,
 *   printerTimeoutMs: number,
 * }}
 */
function getActivePrinterSummary(config) {
  const cfg = config && typeof config === 'object' ? config : {};
  const mode = typeof cfg.printerMode === 'string' ? cfg.printerMode.trim().toLowerCase() : '';
  const usbPrinterName = typeof cfg.usbPrinterName === 'string' ? cfg.usbPrinterName.trim() : '';
  const lanPrinterHost = typeof cfg.lanPrinterHost === 'string' ? cfg.lanPrinterHost.trim() : '';
  const lanPrinterPort = Number(cfg.lanPrinterPort) || 9100;
  const simulatorHost =
    typeof cfg.simulatorHost === 'string' && cfg.simulatorHost.trim()
      ? cfg.simulatorHost.trim()
      : '127.0.0.1';
  const simulatorPort = Number(cfg.simulatorPort) || 9100;
  const printerTimeoutMs = Number(cfg.printerTimeoutMs) || 3000;

  let target;
  if (mode === 'usb') {
    target = usbPrinterName || '(Belum dipilih)';
  } else if (mode === 'lan') {
    target = `${lanPrinterHost}:${lanPrinterPort}`;
  } else if (mode === 'simulator') {
    target = `${simulatorHost}:${simulatorPort}`;
  } else {
    target = '(Mode tidak valid)';
  }

  return {
    mode,
    target,
    usbPrinterName,
    lanPrinterHost,
    lanPrinterPort,
    simulatorHost,
    simulatorPort,
    printerTimeoutMs,
  };
}

/**
 * Prints a parking ticket (or rawEscPosBase64 passthrough) using the single ESC/POS source
 * (src/escpos.js) routed to the configured transport (usb, lan, or simulator).
 *
 * @param {object} payload
 * @param {object} config
 * @returns {Promise<{ ok: true, mode: string, target: string, bytesSent: number }>}
 */
async function printTicket(payload, config) {
  const cfg = config && typeof config === 'object' ? config : {};
  const summary = getActivePrinterSummary(cfg);
  const mode = summary.mode;

  if (!VALID_PRINTER_MODES.includes(mode)) {
    throw new Error(
      `Mode printer tidak dikenal: "${cfg.printerMode}". Pilihan valid: ${VALID_PRINTER_MODES.join(', ')}.`
    );
  }

  // Single source of truth for ESC/POS bytes across all three transports
  const buffer = buildTicketBuffer(payload, {
    siteName: cfg.siteName,
    lostTicketFine: cfg.lostTicketFine,
  });

  if (mode === 'usb') {
    await sendRawToWindowsPrinter({
      printerName: summary.usbPrinterName,
      buffer,
      timeoutMs: Math.max(summary.printerTimeoutMs, 5000),
    });
  } else if (mode === 'lan') {
    await sendRawToTcp({
      host: summary.lanPrinterHost,
      port: summary.lanPrinterPort,
      buffer,
      timeoutMs: summary.printerTimeoutMs,
    });
  } else if (mode === 'simulator') {
    await sendRawToTcp({
      host: summary.simulatorHost,
      port: summary.simulatorPort,
      buffer,
      timeoutMs: summary.printerTimeoutMs,
    });
  }

  return {
    ok: true,
    mode,
    target: summary.target,
    bytesSent: buffer.length,
  };
}

module.exports = {
  printTicket,
  listWindowsPrinters,
  getActivePrinterSummary,
  VALID_PRINTER_MODES,
};
