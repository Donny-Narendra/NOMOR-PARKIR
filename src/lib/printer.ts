import type {
  PaymentMethod,
  PrinterPrintMode,
  ThermalPrinterConfig,
  TicketBarcodeMode,
} from '../types/domain';
import {
  buildEscPosTicketBytes,
  formatRupiahPlain,
  type PrintableTicketData,
} from './thermalEscPos';
import type { EscPosTicketPayload } from '../utils/escposBuilder';
import { buildQrCodeSvgString } from '../utils/qrCodeSvg';
import { printViaRawBT, uint8ArrayToBase64 } from '../utils/rawbtPrinter';
import {
  DEFAULT_BRIDGE_URL,
  fetchBridgeStatus,
  getHardwareBridgeBaseUrl,
  isDesktopApp,
  printTicketOnly,
  setHardwareBridgeBaseUrl,
} from '../services/hardwareBridgeClient';

const STORAGE_KEY = 'nomor_parkir_printer_config';
export const PRINTER_CONFIG_CHANGED_EVENT = 'nomor-parkir:printer-config-changed';

export const DEFAULT_PRINTER_CONFIG: ThermalPrinterConfig = {
  mode: 'webusb',
  paperWidth: '58mm',
  venueName: 'WISATA ALAM TELAGA BIRU',
  footerMessage: 'Terima kasih atas kunjungan Anda. Simpan karcis ini.',
  bridgeUrl: DEFAULT_BRIDGE_URL,
  barcodeMode: 'qr',
};

function normalizeBarcodeMode(value: unknown): TicketBarcodeMode {
  if (value === 'code128' || value === 'both') {
    return value;
  }
  return 'qr';
}

function dispatchPrinterConfigChanged(config: ThermalPrinterConfig): void {
  try {
    if (
      typeof window !== 'undefined' &&
      typeof window.dispatchEvent === 'function' &&
      typeof CustomEvent === 'function'
    ) {
      window.dispatchEvent(
        new CustomEvent<ThermalPrinterConfig>(PRINTER_CONFIG_CHANGED_EVENT, {
          detail: config,
        })
      );
    }
  } catch {
    // Ignore event dispatch errors on non-DOM runtimes
  }
}

// --- WebUSB Minimal Strict Interfaces ---
interface UsbEndpointLike {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
}

interface UsbAlternateInterfaceLike {
  endpoints: UsbEndpointLike[];
}

interface UsbInterfaceLike {
  interfaceNumber: number;
  alternates: UsbAlternateInterfaceLike[];
}

interface UsbConfigurationLike {
  configurationValue: number;
  interfaces: UsbInterfaceLike[];
}

interface UsbDeviceLike {
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration: UsbConfigurationLike | null;
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<{ status: string }>;
}

interface NavigatorWithUsb {
  usb?: {
    requestDevice: (options: { filters: Array<{ classCode?: number }> }) => Promise<UsbDeviceLike>;
    getDevices: () => Promise<UsbDeviceLike[]>;
  };
}

// --- Web Bluetooth Minimal Strict Interfaces ---
interface BluetoothCharacteristicPropertiesLike {
  write: boolean;
  writeWithoutResponse: boolean;
}

interface BluetoothRemoteGATTCharacteristicLike {
  properties: BluetoothCharacteristicPropertiesLike;
  writeValue: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
}

interface BluetoothRemoteGATTServiceLike {
  getCharacteristics: () => Promise<BluetoothRemoteGATTCharacteristicLike[]>;
}

interface BluetoothRemoteGATTServerLike {
  connected: boolean;
  connect: () => Promise<BluetoothRemoteGATTServerLike>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<BluetoothRemoteGATTServiceLike[]>;
}

interface BluetoothDeviceLike {
  name?: string;
  gatt?: BluetoothRemoteGATTServerLike;
}

interface NavigatorWithBluetooth {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<BluetoothDeviceLike>;
  };
}

const BLE_PRINTER_SERVICE_UUIDS: string[] = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Generic BLE Thermal Printer (RPP02N, EPPOS, Panda, etc.)
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Star / ESC-POS BLE Service
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent UART (Mini Bluetooth Printer)
  '0000ff00-0000-1000-8000-00805f9b34fb', // Custom ESC/POS BLE Service
  '0000ae30-0000-1000-8000-00805f9b34fb', // Cat/Mini Pocket Thermal Printer
  '0000fee7-0000-1000-8000-00805f9b34fb', // Zjiang / Gprinter BLE
];

interface CachedUsbConnection {
  device: UsbDeviceLike;
  endpointNumber: number;
  label: string;
}

interface CachedBluetoothConnection {
  device: BluetoothDeviceLike;
  characteristic: BluetoothRemoteGATTCharacteristicLike;
  label: string;
}

let cachedUsb: CachedUsbConnection | null = null;
let cachedBluetooth: CachedBluetoothConnection | null = null;

export interface ConnectedPrinterStatus {
  usbConnected: boolean;
  usbLabel: string | null;
  bluetoothConnected: boolean;
  bluetoothLabel: string | null;
}

export function getConnectedPrinterStatus(): ConnectedPrinterStatus {
  const usbAlive = Boolean(cachedUsb && cachedUsb.device.opened);
  const btAlive = Boolean(cachedBluetooth && cachedBluetooth.device.gatt?.connected);

  if (!usbAlive) cachedUsb = null;
  if (!btAlive) cachedBluetooth = null;

  return {
    usbConnected: usbAlive,
    usbLabel: usbAlive ? (cachedUsb?.label ?? 'USB Thermal Printer') : null,
    bluetoothConnected: btAlive,
    bluetoothLabel: btAlive ? (cachedBluetooth?.label ?? 'Bluetooth Mini Printer') : null,
  };
}

export async function disconnectPrinterDevice(): Promise<void> {
  if (cachedUsb) {
    try {
      await cachedUsb.device.close();
    } catch {
      // Ignore close error
    }
    cachedUsb = null;
  }
  if (cachedBluetooth) {
    try {
      cachedBluetooth.device.gatt?.disconnect();
    } catch {
      // Ignore disconnect error
    }
    cachedBluetooth = null;
  }
}

export function hasSavedWebUsbModeOnDesktop(): boolean {
  if (!isDesktopApp() || typeof window === 'undefined') {
    return false;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return false;
    }
    const parsed = JSON.parse(raw) as { mode?: unknown };
    return parsed?.mode === 'webusb';
  } catch {
    return false;
  }
}

export function loadPrinterConfig(): ThermalPrinterConfig {
  const desktop = isDesktopApp();
  const defaultMode: PrinterPrintMode = desktop ? 'HARDWARE_BRIDGE' : 'webusb';
  const fallbackBridgeUrl = getHardwareBridgeBaseUrl();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_PRINTER_CONFIG,
        mode: defaultMode,
        bridgeUrl: fallbackBridgeUrl,
        barcodeMode: 'qr',
      };
    }
    const parsed = JSON.parse(raw) as {
      mode?: string;
      paperWidth?: string;
      venueName?: string;
      footerMessage?: string;
      bridgeUrl?: string;
      barcodeMode?: unknown;
    };

    let resolvedMode: PrinterPrintMode = defaultMode;
    if (parsed.mode === 'webusb') {
      resolvedMode = desktop ? 'HARDWARE_BRIDGE' : 'webusb';
    } else if (parsed.mode === 'bluetooth') {
      resolvedMode = 'bluetooth';
    } else if (parsed.mode === 'browser_kiosk') {
      resolvedMode = 'browser_kiosk';
    } else if (parsed.mode === 'RAWBT' || parsed.mode === 'rawbt') {
      resolvedMode = 'RAWBT';
    } else if (parsed.mode === 'HARDWARE_BRIDGE' || parsed.mode === 'local_bridge') {
      resolvedMode = 'HARDWARE_BRIDGE';
    }

    const resolvedBridgeUrl =
      desktop
        ? fallbackBridgeUrl
        : typeof parsed.bridgeUrl === 'string' && parsed.bridgeUrl.trim().length > 0
          ? parsed.bridgeUrl.trim().replace(/\/+$/, '')
          : fallbackBridgeUrl;

    return {
      mode: resolvedMode,
      paperWidth: parsed.paperWidth === '80mm' ? '80mm' : '58mm',
      venueName:
        typeof parsed.venueName === 'string' && parsed.venueName.trim().length > 0
          ? parsed.venueName
          : DEFAULT_PRINTER_CONFIG.venueName,
      footerMessage:
        typeof parsed.footerMessage === 'string' && parsed.footerMessage.trim().length > 0
          ? parsed.footerMessage
          : DEFAULT_PRINTER_CONFIG.footerMessage,
      bridgeUrl: resolvedBridgeUrl,
      barcodeMode: normalizeBarcodeMode(parsed.barcodeMode),
    };
  } catch {
    return {
      ...DEFAULT_PRINTER_CONFIG,
      mode: defaultMode,
      bridgeUrl: fallbackBridgeUrl,
      barcodeMode: 'qr',
    };
  }
}

export function savePrinterConfig(config: ThermalPrinterConfig): void {
  const desktop = isDesktopApp();
  const resolvedBridgeUrl = desktop
    ? getHardwareBridgeBaseUrl()
    : typeof config.bridgeUrl === 'string' && config.bridgeUrl.trim().length > 0
      ? setHardwareBridgeBaseUrl(config.bridgeUrl)
      : getHardwareBridgeBaseUrl();

  const effectiveConfig: ThermalPrinterConfig = {
    ...config,
    mode: desktop && config.mode === 'webusb' ? 'HARDWARE_BRIDGE' : config.mode,
    bridgeUrl: resolvedBridgeUrl,
    barcodeMode: normalizeBarcodeMode(config.barcodeMode),
  };

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(effectiveConfig));
  dispatchPrinterConfigChanged(effectiveConfig);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function findUsbOutEndpoint(device: UsbDeviceLike): {
  interfaceNumber: number;
  endpointNumber: number;
} | null {
  const interfaces = device.configuration?.interfaces ?? [];
  for (const iface of interfaces) {
    for (const alt of iface.alternates) {
      const outEp = alt.endpoints.find((ep) => ep.direction === 'out' && ep.type === 'bulk');
      if (outEp) {
        return {
          interfaceNumber: iface.interfaceNumber,
          endpointNumber: outEp.endpointNumber,
        };
      }
    }
  }
  for (const iface of interfaces) {
    for (const alt of iface.alternates) {
      const anyOut = alt.endpoints.find((ep) => ep.direction === 'out');
      if (anyOut) {
        return {
          interfaceNumber: iface.interfaceNumber,
          endpointNumber: anyOut.endpointNumber,
        };
      }
    }
  }
  return null;
}

export async function connectWebUsbPrinter(): Promise<{
  ok: boolean;
  label?: string;
  message: string;
}> {
  if (isDesktopApp()) {
    return {
      ok: false,
      message:
        'Mode USB Direct (WebUSB) tidak didukung di NOMOR-PARKIR Desktop. Gunakan mode Local Hardware Bridge (127.0.0.1:3001) dan pilih printer USB di ikon System Tray → Pengaturan Lokal & PIN.',
    };
  }

  const nav = navigator as unknown as NavigatorWithUsb;
  if (!nav.usb) {
    return {
      ok: false,
      message: 'Browser ini tidak mendukung WebUSB. Gunakan Chrome/Edge Desktop atau Browser Print.',
    };
  }

  try {
    const device = await nav.usb.requestDevice({ filters: [] });
    if (!device.opened) {
      await device.open();
    }
    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }

    const endpointInfo = findUsbOutEndpoint(device);
    if (!endpointInfo) {
      throw new Error('Endpoint cetak USB (OUT) tidak ditemukan pada perangkat ini.');
    }

    await device.claimInterface(endpointInfo.interfaceNumber);
    const label =
      [device.manufacturerName, device.productName].filter(Boolean).join(' ').trim() ||
      'USB Thermal Printer';

    cachedUsb = {
      device,
      endpointNumber: endpointInfo.endpointNumber,
      label,
    };

    return {
      ok: true,
      label,
      message: `Printer USB "${label}" terhubung dan siap mencetak.`,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Koneksi USB dibatalkan.';
    const isNoDeviceSelected =
      (err instanceof Error && err.name === 'NotFoundError') ||
      /no device selected/i.test(reason);
    if (isNoDeviceSelected) {
      return {
        ok: false,
        message:
          'Tidak ada Printer USB yang dipilih. Pilih printer pada dialog browser atau gunakan mode Browser Print / Driver OS.',
      };
    }
    return {
      ok: false,
      message: `Gagal menghubungkan Printer USB (${reason}).`,
    };
  }
}

export async function connectBluetoothPrinter(): Promise<{
  ok: boolean;
  label?: string;
  message: string;
}> {
  const nav = navigator as unknown as NavigatorWithBluetooth;
  if (!nav.bluetooth) {
    return {
      ok: false,
      message:
        'Browser ini tidak mendukung Web Bluetooth. Gunakan Chrome di Android/Desktop atau pilih Browser Print.',
    };
  }

  try {
    const device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_PRINTER_SERVICE_UUIDS,
    });

    if (!device.gatt) {
      throw new Error('Perangkat Bluetooth tidak mendukung GATT BLE.');
    }

    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();

    let writableChar: BluetoothRemoteGATTCharacteristicLike | null = null;
    for (const service of services) {
      const chars = await service.getCharacteristics();
      const found = chars.find(
        (ch) => ch.properties.writeWithoutResponse || ch.properties.write
      );
      if (found) {
        writableChar = found;
        break;
      }
    }

    if (!writableChar) {
      throw new Error(
        'Karakteristik cetak BLE tidak ditemukan. Jika printer memakai Bluetooth Classic SPP, gunakan mode Browser Print / Driver OS.'
      );
    }

    const label = device.name?.trim() || 'Bluetooth Mini Printer';
    cachedBluetooth = {
      device,
      characteristic: writableChar,
      label,
    };

    return {
      ok: true,
      label,
      message: `Printer Bluetooth "${label}" terhubung dan siap mencetak.`,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Pemilihan Bluetooth dibatalkan.';
    return {
      ok: false,
      message: `Gagal menghubungkan Printer Bluetooth (${reason}).`,
    };
  }
}

export async function connectPrinterDevice(
  mode: PrinterPrintMode
): Promise<{ ok: boolean; label?: string; message: string }> {
  const redirectedFromWebUsb = mode === 'webusb' && isDesktopApp();
  const effectiveMode: PrinterPrintMode = redirectedFromWebUsb ? 'HARDWARE_BRIDGE' : mode;

  if (effectiveMode === 'webusb') {
    return connectWebUsbPrinter();
  }
  if (effectiveMode === 'bluetooth') {
    return connectBluetoothPrinter();
  }
  if (effectiveMode === 'HARDWARE_BRIDGE') {
    const status = await fetchBridgeStatus();
    if (!status) {
      return {
        ok: false,
        message: redirectedFromWebUsb
          ? 'Mode WebUSB dialihkan otomatis ke Local Hardware Bridge, namun bridge (127.0.0.1:3001) belum terdeteksi. Pastikan NOMOR-PARKIR Desktop sedang berjalan.'
          : 'Local Hardware Bridge (127.0.0.1:3001) belum terdeteksi. Pastikan NOMOR-PARKIR Desktop atau hardware-bridge sedang berjalan.',
      };
    }
    return {
      ok: true,
      label: `Bridge (${status.printer.mode.toUpperCase()}: ${status.printer.target})`,
      message: redirectedFromWebUsb
        ? `Mode WebUSB dialihkan otomatis ke Local Hardware Bridge — Printer ${status.printer.mode.toUpperCase()} (${status.printer.target}).`
        : `Terhubung ke Local Hardware Bridge — Printer ${status.printer.mode.toUpperCase()} (${status.printer.target}).`,
    };
  }
  if (effectiveMode === 'RAWBT') {
    return {
      ok: true,
      label: 'RawBT Android Bridge',
      message:
        'Mode RawBT tidak memerlukan pairing browser — pastikan aplikasi RawBT terpasang dan printer Bluetooth sudah dipasangkan di HP Android.',
    };
  }
  return {
    ok: true,
    label: 'Browser Print / Driver OS',
    message: 'Mode Browser Print siap memakai printer USB/Bluetooth yang terpasang di sistem.',
  };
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

export function buildBrowserPrintReceiptHtml(
  ticket: PrintableTicketData,
  config: ThermalPrinterConfig
): string {
  const is80mm = config.paperWidth === '80mm';
  const widthCss = is80mm ? '80mm' : '58mm';
  const ticketFontSize = is80mm ? '36px' : '30px';
  const ticketLetterSpacing = is80mm ? '0.18em' : '0.12em';
  const qrPixelSize = is80mm ? 124 : 104;
  const venueName = (config.venueName.trim() || 'WISATA ALAM TELAGA BIRU').toUpperCase();
  const subtitle = ticket.receiptType === 'EXIT' ? 'STRUK KELUAR PARKIR' : 'KARCIS PARKIR RESMI';
  const footerMessage = config.footerMessage.trim() || 'Terima kasih atas kunjungan Anda.';
  const isVipTicket = Boolean(ticket.isVip || ticket.paymentMethod === 'VIP');
  const tarifText = isVipTicket ? 'GRATIS / VIP' : formatRupiahPlain(ticket.amount);
  const normalizedTicketNumber = ticket.ticketNumber.trim().toUpperCase() || '000000';
  const qrCodeSvg = buildQrCodeSvgString(normalizedTicketNumber, qrPixelSize);

  const safePlateNumber = (ticket.plateNumber ?? '').trim().toUpperCase();
  const safeVehicleName = (ticket.vehicleName ?? '').trim();
  const isDispenser = ticket.entrySource === 'DISPENSER';
  const isGeneralOptionA =
    isDispenser && (ticket.isGeneralDispenser === true || safeVehicleName.length === 0);

  const detailPrimaryRowsHtml = !isDispenser
    ? [
        `<div class="row"><span>Plat Nomor</span><span class="bold uppercase">${escapeHtml(safePlateNumber || '-')}</span></div>`,
        `<div class="row"><span>Kendaraan</span><span>${escapeHtml(safeVehicleName || '-')}</span></div>`,
      ].join('\n    ')
    : [
        safePlateNumber.length > 0
          ? `<div class="row"><span>Plat Nomor</span><span class="bold uppercase">${escapeHtml(safePlateNumber)}</span></div>`
          : '',
        isGeneralOptionA
          ? '<div class="row"><span>Jenis</span><span class="bold">Ditentukan di Keluar</span></div>'
          : `<div class="row"><span>Kendaraan</span><span>${escapeHtml(safeVehicleName)}</span></div>`,
      ]
        .filter(Boolean)
        .join('\n    ');

  const exitRowsHtml = [
    ticket.exitTimeFormatted && ticket.exitTimeFormatted.trim().length > 0
      ? `<div class="row"><span>Jam Keluar</span><span>${escapeHtml(ticket.exitTimeFormatted)}</span></div>`
      : '',
    ticket.paymentMethod
      ? `<div class="row"><span>Metode</span><span>${escapeHtml(formatPaymentMethodLabel(ticket.paymentMethod))}</span></div>`
      : '',
  ]
    .filter(Boolean)
    .join('\n    ');

  const rateSectionHtml =
    isGeneralOptionA && !isVipTicket
      ? '<div class="dispenser-rate-note bold center">Tarif sesuai kendaraan di pintu keluar</div>'
      : `<div class="row total"><span>TARIF</span><span>${escapeHtml(tarifText)}</span></div>`;

  const vipReasonRowHtml =
    isVipTicket && ticket.vipReason && ticket.vipReason.trim().length > 0
      ? `<div class="row vip-reason"><span>Alasan VIP</span><span>${escapeHtml(ticket.vipReason.trim())}</span></div>`
      : '';
  const isReprintTicket = ticket.isReprint === true;
  const reprintBadgeHtml = isReprintTicket
    ? '<div class="reprint-badge">[CETAK ULANG / DUPLIKAT]</div>'
    : '';
  const reprintTimeHtml =
    isReprintTicket && ticket.reprintTime && ticket.reprintTime.trim().length > 0
      ? `<div class="reprint-time">Dicetak ulang: ${escapeHtml(ticket.reprintTime.trim())}</div>`
      : '';

  const dispenserWarningHtml = isDispenser
    ? '<div class="dispenser-warning bold">SIMPAN KARCIS INI • KARCIS HILANG WAJIB TUNJUKKAN STNK</div>'
    : '';
  const dispenserFineHtml =
    isDispenser &&
    typeof ticket.lostTicketFine === 'number' &&
    Number.isFinite(ticket.lostTicketFine) &&
    ticket.lostTicketFine > 0
      ? `<div class="dispenser-fine bold">Denda karcis hilang: ${escapeHtml(formatRupiahPlain(ticket.lostTicketFine))}</div>`
      : '';

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${widthCss} auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
      width: ${widthCss};
      margin: 0 auto;
      padding: 6px;
      color: #000000;
      font-size: 11px;
      line-height: 1.4;
    }
    @media print {
      body {
        width: ${widthCss};
        margin: 0;
        padding: 2mm;
      }
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .uppercase { text-transform: uppercase; }
    .venue-title { font-size: 13px; font-weight: 700; text-transform: uppercase; }
    .subtitle { font-size: 11px; margin-top: 2px; }
    .reprint-badge { font-size: 11px; font-weight: 700; margin-top: 3px; letter-spacing: 0.04em; }
    .divider-double { border-top: 2px solid #000000; margin: 8px 0; }
    .divider-dashed { border-top: 1px dashed #000000; margin: 8px 0; }
    .hero { text-align: center; padding: 4px 0; }
    .ticket-label {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.22em;
      padding-left: 0.22em;
      margin-bottom: 4px;
    }
    .ticket-number {
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
      font-size: ${ticketFontSize};
      font-weight: 800;
      letter-spacing: ${ticketLetterSpacing};
      padding-left: ${ticketLetterSpacing};
      line-height: 1.05;
      white-space: nowrap;
      text-align: center;
    }
    .ticket-qr {
      display: flex;
      justify-content: center;
      align-items: center;
      margin-top: 6px;
    }
    .ticket-qr svg {
      display: block;
      width: ${qrPixelSize}px;
      height: ${qrPixelSize}px;
    }
    .details { display: flex; flex-direction: column; gap: 4px; }
    .row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
    .total { font-size: 14px; font-weight: 700; }
    .vip-reason { margin-top: 4px; font-size: 10px; }
    .dispenser-rate-note { font-size: 11px; line-height: 1.35; }
    .footer { text-align: center; font-size: 11px; line-height: 1.35; }
    .reprint-time { font-size: 10px; margin-bottom: 3px; }
    .dispenser-warning { font-size: 10px; line-height: 1.35; margin-bottom: 3px; }
    .dispenser-fine { font-size: 11px; line-height: 1.35; margin-bottom: 4px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="venue-title">${escapeHtml(venueName)}</div>
    <div class="subtitle">${escapeHtml(subtitle)}</div>
    ${reprintBadgeHtml}
  </div>
  <div class="divider-double"></div>
  <div class="hero">
    <div class="ticket-label">NO. KARCIS</div>
    <div class="ticket-number">${escapeHtml(normalizedTicketNumber)}</div>
    <div class="ticket-qr">${qrCodeSvg}</div>
  </div>
  <div class="divider-double"></div>
  <div class="details">
    ${detailPrimaryRowsHtml}
    <div class="row"><span>Jam Masuk</span><span>${escapeHtml(ticket.entryTimeFormatted)}</span></div>
    ${exitRowsHtml}
  </div>
  <div class="divider-dashed"></div>
  ${rateSectionHtml}
  ${vipReasonRowHtml}
  <div class="divider-dashed"></div>
  <div class="footer">${reprintTimeHtml}${dispenserWarningHtml}${dispenserFineHtml}${escapeHtml(footerMessage)}</div>
</body>
</html>`;
}

export function printViaBrowserKiosk(
  ticket: PrintableTicketData,
  config: ThermalPrinterConfig
): { ok: boolean; message: string } {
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
    return { ok: false, message: 'Gagal membuka jendela cetak browser.' };
  }

  const html = buildBrowserPrintReceiptHtml(ticket, config);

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

  return { ok: true, message: `Struk dikirim ke Browser Print (${config.paperWidth}).` };
}

async function printViaWebUsb(
  ticket: PrintableTicketData,
  config: ThermalPrinterConfig
): Promise<{ ok: boolean; message: string }> {
  if (!cachedUsb || !cachedUsb.device.opened) {
    const conn = await connectWebUsbPrinter();
    if (!conn.ok) {
      return { ok: false, message: conn.message };
    }
  }

  if (!cachedUsb) {
    return { ok: false, message: 'Printer USB belum terhubung.' };
  }

  try {
    const bytes = buildEscPosTicketBytes(ticket, config);
    const bufferCopy = new Uint8Array(bytes).buffer;
    await cachedUsb.device.transferOut(cachedUsb.endpointNumber, bufferCopy);
    return {
      ok: true,
      message: `Karcis ${ticket.ticketNumber} dicetak via USB (${cachedUsb.label}, ${config.paperWidth}).`,
    };
  } catch (err) {
    cachedUsb = null;
    const reason = err instanceof Error ? err.message : 'Koneksi USB terputus.';
    return {
      ok: false,
      message: `Gagal cetak via WebUSB (${reason}). Hubungkan ulang printer atau gunakan Browser Print.`,
    };
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function printViaBluetooth(
  ticket: PrintableTicketData,
  config: ThermalPrinterConfig
): Promise<{ ok: boolean; message: string }> {
  if (!cachedBluetooth || !cachedBluetooth.device.gatt?.connected) {
    const conn = await connectBluetoothPrinter();
    if (!conn.ok) {
      return { ok: false, message: conn.message };
    }
  }

  if (!cachedBluetooth) {
    return { ok: false, message: 'Printer Bluetooth belum terhubung.' };
  }

  try {
    const bytes = buildEscPosTicketBytes(ticket, config);
    const chunkSize = 100;
    const char = cachedBluetooth.characteristic;

    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const slice = bytes.slice(offset, offset + chunkSize);
      const bufferCopy = new Uint8Array(slice).buffer;
      if (char.properties.writeWithoutResponse && char.writeValueWithoutResponse) {
        await char.writeValueWithoutResponse(bufferCopy);
      } else {
        await char.writeValue(bufferCopy);
      }
      if (offset + chunkSize < bytes.length) {
        await sleepMs(25);
      }
    }

    return {
      ok: true,
      message: `Karcis ${ticket.ticketNumber} dicetak via Bluetooth (${cachedBluetooth.label}, ${config.paperWidth}).`,
    };
  } catch (err) {
    cachedBluetooth = null;
    const reason = err instanceof Error ? err.message : 'Koneksi Bluetooth terputus.';
    return {
      ok: false,
      message: `Gagal cetak via Bluetooth (${reason}).`,
    };
  }
}

export async function printParkingTicket(
  ticket: EscPosTicketPayload | PrintableTicketData,
  config: ThermalPrinterConfig = loadPrinterConfig()
): Promise<{ ok: boolean; message: string }> {
  const effectiveMode: PrinterPrintMode =
    config.mode === 'webusb' && isDesktopApp() ? 'HARDWARE_BRIDGE' : config.mode;

  if (effectiveMode === 'HARDWARE_BRIDGE') {
    const bytes = buildEscPosTicketBytes(ticket, config);
    const res = await printTicketOnly({
      ticketNumber: ticket.ticketNumber,
      entryTime: ticket.entryTimeFormatted,
      siteName: config.venueName,
      footerMessage: config.footerMessage,
      barcodeMode: normalizeBarcodeMode(config.barcodeMode),
      vehicleName: ticket.vehicleName ?? undefined,
      lostTicketFine: ticket.lostTicketFine,
      isReprint: ticket.isReprint,
      reprintTime: ticket.reprintTime,
      rawEscPosBase64: uint8ArrayToBase64(bytes),
    });
    return { ok: res.ok, message: res.message };
  }
  if (effectiveMode === 'RAWBT') {
    const res = printViaRawBT(ticket, config);
    return { ok: res.ok, message: res.message };
  }
  if (effectiveMode === 'browser_kiosk') {
    return printViaBrowserKiosk(ticket, config);
  }
  if (effectiveMode === 'bluetooth') {
    return printViaBluetooth(ticket, config);
  }
  return printViaWebUsb(ticket, config);
}
