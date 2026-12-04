import type { PrinterPrintMode, ThermalPrinterConfig } from '../types/domain';
import {
  buildEscPosTicketBytes,
  formatRupiahPlain,
  type PrintableTicketData,
} from './thermalEscPos';
import type { EscPosTicketPayload } from '../utils/escposBuilder';
import { printViaRawBT } from '../utils/rawbtPrinter';

const STORAGE_KEY = 'nomor_parkir_printer_config';

export const DEFAULT_PRINTER_CONFIG: ThermalPrinterConfig = {
  mode: 'webusb',
  paperWidth: '58mm',
  venueName: 'WISATA ALAM TELAGA BIRU',
  footerMessage: 'Terima kasih atas kunjungan Anda. Simpan karcis ini.',
};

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

export function loadPrinterConfig(): ThermalPrinterConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PRINTER_CONFIG;
    const parsed = JSON.parse(raw) as {
      mode?: string;
      paperWidth?: string;
      venueName?: string;
      footerMessage?: string;
    };

    let resolvedMode: PrinterPrintMode = 'webusb';
    if (parsed.mode === 'bluetooth') {
      resolvedMode = 'bluetooth';
    } else if (parsed.mode === 'browser_kiosk') {
      resolvedMode = 'browser_kiosk';
    } else if (parsed.mode === 'RAWBT' || parsed.mode === 'rawbt') {
      resolvedMode = 'RAWBT';
    }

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
    };
  } catch {
    return DEFAULT_PRINTER_CONFIG;
  }
}

export function savePrinterConfig(config: ThermalPrinterConfig): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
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
  if (mode === 'webusb') {
    return connectWebUsbPrinter();
  }
  if (mode === 'bluetooth') {
    return connectBluetoothPrinter();
  }
  if (mode === 'RAWBT') {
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

export function printViaBrowserKiosk(
  ticket: PrintableTicketData,
  config: ThermalPrinterConfig
): { ok: boolean; message: string } {
  const widthCss = config.paperWidth === '80mm' ? '80mm' : '58mm';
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

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${widthCss} auto; margin: 2mm; }
    body {
      font-family: 'JetBrains Mono', monospace;
      width: ${widthCss};
      margin: 0 auto;
      padding: 6px;
      color: #000000;
      font-size: 11px;
      line-height: 1.4;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .divider { border-top: 1px dashed #000000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; }
    .total { font-size: 13px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="center bold">${escapeHtml(config.venueName.toUpperCase())}</div>
  <div class="center">KARCIS PARKIR RESMI</div>
  <div class="divider"></div>
  <div class="row"><span>No. Karcis</span><span class="bold">${escapeHtml(ticket.ticketNumber)}</span></div>
  <div class="row"><span>Plat Nomor</span><span class="bold">${escapeHtml(ticket.plateNumber)}</span></div>
  <div class="row"><span>Kendaraan</span><span>${escapeHtml(ticket.vehicleName)}</span></div>
  <div class="row"><span>Jam Masuk</span><span>${escapeHtml(ticket.entryTimeFormatted)}</span></div>
  <div class="divider"></div>
  <div class="row total"><span>TARIF</span><span>${escapeHtml(formatRupiahPlain(ticket.amount))}</span></div>
  <div class="divider"></div>
  <div class="center">${escapeHtml(config.footerMessage)}</div>
</body>
</html>`;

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
  if (config.mode === 'RAWBT') {
    const res = printViaRawBT(ticket, config);
    return { ok: res.ok, message: res.message };
  }
  if (config.mode === 'browser_kiosk') {
    return printViaBrowserKiosk(ticket, config);
  }
  if (config.mode === 'bluetooth') {
    return printViaBluetooth(ticket, config);
  }
  return printViaWebUsb(ticket, config);
}
