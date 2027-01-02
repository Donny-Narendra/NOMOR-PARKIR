import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  CheckCircle2,
  Cpu,
  Link2,
  Monitor,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  ScanBarcode,
  Smartphone,
  Unplug,
  Usb,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  connectPrinterDevice,
  disconnectPrinterDevice,
  getConnectedPrinterStatus,
  hasSavedWebUsbModeOnDesktop,
  loadPrinterConfig,
  printParkingTicket,
  savePrinterConfig,
  type ConnectedPrinterStatus,
} from '../../lib/printer';
import {
  DEFAULT_BRIDGE_URL,
  disconnectBridge,
  ensureBridgeConnected,
  fetchBridgeStatus,
  getHardwareBridgeBaseUrl,
  isDesktopApp,
  setHardwareBridgeBaseUrl,
  shouldAutoConnectBridge,
  subscribeBridgeStatus,
  testBridgePrint,
  type BridgeConnectionState,
} from '../../services/hardwareBridgeClient';
import { formatRupiahPlain, type PrintableTicketData } from '../../lib/thermalEscPos';
import {
  getOrCreateDevicePrefix,
  isValidDevicePrefix,
  setDevicePrefix,
} from '../../utils/devicePrefix';
import { isAndroidDevice } from '../../utils/rawbtPrinter';
import { buildQrCodeSvgString } from '../../utils/qrCodeSvg';
import type {
  HardwareBridgeStatus,
  PrinterPaperWidth,
  PrinterPrintMode,
  ThermalPrinterConfig,
  TicketBarcodeMode,
} from '../../types/domain';

const SAMPLE_TICKET_BASE: Omit<PrintableTicketData, 'ticketNumber'> = {
  plateNumber: 'B 1234 XYZ',
  vehicleName: 'Mobil Pribadi',
  entryTimeFormatted: '10/12/26 08.48 WIB',
  amount: 5000,
};

const BARCODE_MODE_OPTIONS: readonly {
  value: TicketBarcodeMode;
  label: string;
  description: string;
}[] = [
  {
    value: 'qr',
    label: 'QR Code',
    description: 'Scanner 2D / Kamera HP',
  },
  {
    value: 'code128',
    label: 'Barcode Garis Code 128',
    description: 'Scanner Laser 1D',
  },
  {
    value: 'both',
    label: 'Keduanya',
    description: 'QR + Barcode 1D',
  },
];

interface BarcodeBarRect {
  x: number;
  width: number;
}

const DIGIT_BAR_PATTERNS: Record<string, readonly number[]> = {
  '0': [2, 1, 2, 2, 2, 2],
  '1': [2, 2, 2, 1, 2, 2],
  '2': [2, 2, 2, 2, 2, 1],
  '3': [1, 2, 1, 2, 2, 3],
  '4': [1, 2, 1, 3, 2, 2],
  '5': [1, 3, 1, 2, 2, 2],
  '6': [1, 2, 2, 2, 1, 3],
  '7': [1, 2, 2, 3, 1, 2],
  '8': [1, 3, 2, 2, 1, 2],
  '9': [2, 2, 1, 2, 1, 3],
};

function buildCode128PreviewBars(code: string): { bars: BarcodeBarRect[]; totalWidth: number } {
  const digits = code.replace(/\D/g, '').padStart(6, '0').slice(-6);
  const startPattern: readonly number[] = [2, 1, 1, 2, 3, 2];
  const stopPattern: readonly number[] = [2, 3, 3, 1, 1, 1, 2];
  const widths: number[] = [...startPattern];
  for (const ch of digits) {
    const pattern = DIGIT_BAR_PATTERNS[ch] ?? DIGIT_BAR_PATTERNS['0'] ?? [2, 1, 2, 2, 2, 2];
    widths.push(...pattern);
  }
  widths.push(...stopPattern);

  const bars: BarcodeBarRect[] = [];
  let cursor = 6;
  for (let i = 0; i < widths.length; i += 1) {
    const w = widths[i] ?? 1;
    if (i % 2 === 0) {
      bars.push({ x: cursor, width: w });
    }
    cursor += w;
  }
  return { bars, totalWidth: cursor + 6 };
}

function formatBridgePrinterSummary(status: HardwareBridgeStatus | null): string {
  const printer = status?.printer;
  if (!printer) {
    return 'Belum terdeteksi';
  }
  const modeLabel = printer.mode.toUpperCase();
  const target =
    printer.mode.toLowerCase() === 'usb'
      ? printer.usbPrinterName || printer.target
      : printer.target || printer.usbPrinterName;
  return target ? `${modeLabel} — ${target}` : modeLabel;
}

export const PrinterConfigTab: React.FC = () => {
  const isDesktop = isDesktopApp();
  const [wasWebUsbAutoRedirected] = useState<boolean>(() => hasSavedWebUsbModeOnDesktop());
  const [config, setConfig] = useState<ThermalPrinterConfig>(() => loadPrinterConfig());
  const [bridgeUrlInput, setBridgeUrlInput] = useState<string>(
    () => loadPrinterConfig().bridgeUrl || getHardwareBridgeBaseUrl() || DEFAULT_BRIDGE_URL
  );
  const [bridgeUrlError, setBridgeUrlError] = useState<string | null>(null);
  const [devicePrefixInput, setDevicePrefixInput] = useState<string>(() =>
    getOrCreateDevicePrefix()
  );
  const [prefixError, setPrefixError] = useState<string | null>(null);
  const [connStatus, setConnStatus] = useState<ConnectedPrinterStatus>(() =>
    getConnectedPrinterStatus()
  );
  const [bridgeWsState, setBridgeWsState] = useState<BridgeConnectionState>('disconnected');
  const [bridgeStatus, setBridgeStatus] = useState<HardwareBridgeStatus | null>(null);
  const [isRefreshingBridge, setIsRefreshingBridge] = useState<boolean>(false);
  const [isTestingBridge, setIsTestingBridge] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  const isHardwareBridgeMode = config.mode === 'HARDWARE_BRIDGE';
  const activeBarcodeMode: TicketBarcodeMode = config.barcodeMode ?? 'qr';

  useEffect(() => {
    if (wasWebUsbAutoRedirected) {
      savePrinterConfig(config);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wasWebUsbAutoRedirected]);

  useEffect(() => {
    if (!isHardwareBridgeMode) {
      return;
    }

    const unsubscribe = subscribeBridgeStatus((nextState, nextStatus) => {
      setBridgeWsState(nextState);
      setBridgeStatus(nextStatus);
    });
    ensureBridgeConnected();

    return () => {
      unsubscribe();
      if (!shouldAutoConnectBridge()) {
        disconnectBridge();
      }
    };
  }, [isHardwareBridgeMode]);

  const activePreviewPrefix = isValidDevicePrefix(devicePrefixInput)
    ? devicePrefixInput.trim()
    : getOrCreateDevicePrefix();
  const sampleTicket: PrintableTicketData = {
    ...SAMPLE_TICKET_BASE,
    ticketNumber: `${activePreviewPrefix}0004`,
  };
  const previewQrSvg = useMemo(
    () =>
      buildQrCodeSvgString(
        sampleTicket.ticketNumber,
        config.paperWidth === '80mm' ? 112 : 96
      ),
    [sampleTicket.ticketNumber, config.paperWidth]
  );
  const previewCode128 = useMemo(
    () => buildCode128PreviewBars(sampleTicket.ticketNumber),
    [sampleTicket.ticketNumber]
  );

  const refreshStatus = (): void => {
    setConnStatus(getConnectedPrinterStatus());
  };

  const handleRefreshBridgeStatus = async (): Promise<void> => {
    setIsRefreshingBridge(true);
    try {
      const fresh = await fetchBridgeStatus();
      if (fresh) {
        setBridgeStatus(fresh);
        setFeedback({
          ok: true,
          text: `Status Bridge diperbarui (${formatBridgePrinterSummary(fresh)}).`,
        });
      } else {
        setFeedback({
          ok: false,
          text: 'Local Hardware Bridge belum merespons. Pastikan layanan Bridge sedang berjalan.',
        });
      }
    } finally {
      setIsRefreshingBridge(false);
    }
  };

  const resolveValidBridgeUrl = (): string | null => {
    if (isDesktop) {
      setBridgeUrlError(null);
      return getHardwareBridgeBaseUrl();
    }
    const candidate = (bridgeUrlInput.trim() || DEFAULT_BRIDGE_URL).replace(/\/+$/, '');
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Protokol tidak valid');
      }
      setBridgeUrlError(null);
      return candidate;
    } catch {
      const msg =
        'URL Local Hardware Bridge harus berupa URL http:// atau https:// yang valid (contoh: http://127.0.0.1:3001).';
      setBridgeUrlError(msg);
      setFeedback({ ok: false, text: msg });
      return null;
    }
  };

  const validateAndPersistSettings = (): ThermalPrinterConfig | null => {
    const trimmed = devicePrefixInput.trim();
    if (!isValidDevicePrefix(trimmed)) {
      const msg =
        'Kode prefix harus 2 digit angka 1–9 tanpa angka 0 (contoh: 11 untuk Pos 1, 12 untuk Pos 2).';
      setPrefixError(msg);
      setFeedback({ ok: false, text: msg });
      return null;
    }

    let nextBridgeUrl = config.bridgeUrl || getHardwareBridgeBaseUrl() || DEFAULT_BRIDGE_URL;
    if (config.mode === 'HARDWARE_BRIDGE' || bridgeUrlInput.trim().length > 0) {
      const validated = resolveValidBridgeUrl();
      if (!validated) {
        return null;
      }
      nextBridgeUrl = validated;
      if (!isDesktop) {
        try {
          setHardwareBridgeBaseUrl(validated);
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'URL Local Hardware Bridge tidak valid.';
          setBridgeUrlError(msg);
          setFeedback({ ok: false, text: msg });
          return null;
        }
      }
    }

    const nextConfig: ThermalPrinterConfig = {
      ...config,
      bridgeUrl: nextBridgeUrl,
      barcodeMode: activeBarcodeMode,
    };

    const savedPrefix = setDevicePrefix(trimmed);
    setDevicePrefixInput(savedPrefix);
    setPrefixError(null);
    setBridgeUrlInput(nextBridgeUrl);
    setConfig(nextConfig);
    savePrinterConfig(nextConfig);
    return nextConfig;
  };

  const handleSave = (e: React.FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const saved = validateAndPersistSettings();
    if (!saved) {
      return;
    }
    if (saved.mode === 'HARDWARE_BRIDGE') {
      ensureBridgeConnected();
    }
    setFeedback({
      ok: true,
      text: 'Konfigurasi printer thermal & kode prefix perangkat berhasil disimpan.',
    });
  };

  const handleConnectDevice = async (): Promise<void> => {
    savePrinterConfig(config);
    setIsConnecting(true);
    setFeedback(null);
    try {
      const res = await connectPrinterDevice(config.mode);
      refreshStatus();
      setFeedback({ ok: res.ok, text: res.message });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnectDevice = async (): Promise<void> => {
    await disconnectPrinterDevice();
    refreshStatus();
    setFeedback({ ok: true, text: 'Koneksi perangkat printer diputuskan.' });
  };

  const handleTestPrint = async (): Promise<void> => {
    const saved = validateAndPersistSettings();
    if (!saved) {
      return;
    }
    setIsPrinting(true);
    setFeedback(null);
    try {
      const result = await printParkingTicket(sampleTicket, saved);
      refreshStatus();
      setFeedback({ ok: result.ok, text: result.message });
    } finally {
      setIsPrinting(false);
    }
  };

  const handleTestBridgePrint = async (): Promise<void> => {
    const saved = validateAndPersistSettings();
    if (!saved) {
      return;
    }
    setIsTestingBridge(true);
    setFeedback(null);
    try {
      ensureBridgeConnected();
      const result = await testBridgePrint({
        siteName: saved.venueName,
        footerMessage: saved.footerMessage,
        barcodeMode: saved.barcodeMode ?? 'qr',
        ticketNumber: sampleTicket.ticketNumber,
      });
      const fresh = await fetchBridgeStatus();
      if (fresh) {
        setBridgeStatus(fresh);
      }
      setFeedback({ ok: result.ok, text: result.message });
    } finally {
      setIsTestingBridge(false);
    }
  };

  const setMode = (mode: PrinterPrintMode): void => {
    if (isDesktop && mode === 'webusb') {
      setConfig((prev) => ({ ...prev, mode: 'HARDWARE_BRIDGE' }));
      setFeedback({
        ok: false,
        text: 'Mode USB Direct (WebUSB) tidak tersedia di NOMOR-PARKIR Desktop. Gunakan Local Hardware Bridge (http://127.0.0.1:3001).',
      });
      return;
    }
    setBridgeUrlError(null);
    setConfig((prev) => ({ ...prev, mode }));
  };

  const setPaperWidth = (paperWidth: PrinterPaperWidth): void => {
    setConfig((prev) => ({ ...prev, paperWidth }));
  };

  const setBarcodeMode = (barcodeMode: TicketBarcodeMode): void => {
    setConfig((prev) => ({ ...prev, barcodeMode }));
  };

  const isDirectMode = config.mode === 'webusb' || config.mode === 'bluetooth';
  const isRawBtMode = config.mode === 'RAWBT';
  const isAndroid = isAndroidDevice();
  const activeDeviceLabel =
    config.mode === 'webusb'
      ? connStatus.usbLabel
      : config.mode === 'bluetooth'
        ? connStatus.bluetoothLabel
        : isHardwareBridgeMode
          ? `Local Hardware Bridge (${bridgeUrlInput.trim() || DEFAULT_BRIDGE_URL})`
          : 'Driver OS / Browser Print';
  const isDeviceConnected =
    config.mode === 'webusb'
      ? connStatus.usbConnected
      : config.mode === 'bluetooth'
        ? connStatus.bluetoothConnected
        : true;

  const wsLabel =
    bridgeWsState === 'connected'
      ? 'Terhubung'
      : bridgeWsState === 'connecting'
        ? 'Menghubungkan...'
        : 'Terputus';
  const arduinoConnected = Boolean(bridgeStatus?.arduino?.connected);
  const arduinoPortLabel = bridgeStatus?.arduino?.activePort
    ? `Terhubung (${bridgeStatus.arduino.activePort})`
    : arduinoConnected
      ? 'Terhubung'
      : 'Terputus';
  const bridgePrinterLabel = formatBridgePrinterSummary(bridgeStatus);

  const showQrPreview = activeBarcodeMode === 'qr' || activeBarcodeMode === 'both';
  const showCode128Preview = activeBarcodeMode === 'code128' || activeBarcodeMode === 'both';

  return (
    <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
      <div className="px-4 sm:px-6 py-5 border-b border-[#E2E8F0]">
        <h2 className="font-headline text-lg font-bold text-[#0F172A]">
          Konfigurasi Printer Thermal
        </h2>
        <p className="text-sm text-[#475569] mt-0.5">
          Pilih koneksi USB Direct (Desktop), Bluetooth Mini Printer, Browser Print, RawBT Android,
          atau Local Hardware Bridge (PC Loket).
        </p>
      </div>

      <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Kiri: Form Konfigurasi */}
        <form className="lg:col-span-7 min-w-0 space-y-5" onSubmit={handleSave}>
          {wasWebUsbAutoRedirected && (
            <div
              role="alert"
              className="p-3.5 rounded-lg border border-[#D97706]/50 bg-[#FEF3C7] text-xs text-[#78350F] flex items-start gap-2.5 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
              <span>
                Mode <strong>USB Direct (WebUSB)</strong> tidak didukung di{' '}
                <strong>NOMOR-PARKIR Desktop</strong> karena aplikasi Desktop tidak menggunakan
                dialog WebUSB browser. Konfigurasi printer Anda telah dialihkan otomatis ke{' '}
                <strong>Local Hardware Bridge (http://127.0.0.1:3001)</strong>. Pilih printer USB
                Anda melalui ikon <strong>System Tray → Pengaturan Lokal &amp; PIN</strong>.
              </span>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`p-3.5 rounded-lg border text-sm font-medium flex items-start gap-2.5 ${
                feedback.ok
                  ? 'border-[#16A34A]/40 bg-[#DCFCE7] text-[#14532D]'
                  : 'border-[#D97706]/50 bg-[#FEF3C7] text-[#78350F]'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="break-words min-w-0">{feedback.text}</span>
            </div>
          )}

          {/* Mode Cetak */}
          <div>
            <span className="block text-sm font-semibold text-[#0F172A] mb-2">
              Metode Koneksi Printer
            </span>
            <div className="grid grid-cols-1 gap-2.5">
              <label
                className={`min-h-[48px] px-4 py-3 rounded-lg border flex items-center gap-3 transition-colors ${
                  isDesktop
                    ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8] opacity-70 cursor-not-allowed'
                    : config.mode === 'webusb'
                      ? 'border-2 border-[#2563EB] bg-[#EFF6FF] text-[#0F172A] cursor-pointer'
                      : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:bg-[#F8FAFC] cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name="printer-mode"
                  disabled={isDesktop}
                  checked={config.mode === 'webusb'}
                  onChange={() => setMode('webusb')}
                  className="text-[#2563EB] focus:ring-[#2563EB] disabled:cursor-not-allowed"
                />
                <Usb
                  className={`w-4 h-4 shrink-0 ${isDesktop ? 'text-[#94A3B8]' : 'text-[#2563EB]'}`}
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F172A] flex flex-wrap items-center gap-2">
                    <span>USB Direct (WebUSB — Desktop PC)</span>
                    {isDesktop && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FEF3C7] text-[#92400E] border border-[#D97706]/30">
                        Tidak tersedia di Desktop App
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#475569]">
                    {isDesktop
                      ? 'Khusus browser Chrome/Edge — di Aplikasi Desktop gunakan Local Hardware Bridge di bawah'
                      : 'Terhubung langsung ke printer thermal USB tanpa dialog COM port'}
                  </div>
                </div>
              </label>

              <label
                className={`min-h-[48px] px-4 py-3 rounded-lg border flex items-center gap-3 cursor-pointer transition-colors ${
                  config.mode === 'bluetooth'
                    ? 'border-2 border-[#2563EB] bg-[#EFF6FF] text-[#0F172A]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <input
                  type="radio"
                  name="printer-mode"
                  checked={config.mode === 'bluetooth'}
                  onChange={() => setMode('bluetooth')}
                  className="text-[#2563EB] focus:ring-[#2563EB]"
                />
                <Bluetooth className="w-4 h-4 text-[#2563EB] shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F172A]">
                    Bluetooth Mini Printer (Desktop &amp; Android)
                  </div>
                  <div className="text-xs text-[#475569]">
                    Pairing langsung via Web Bluetooth (BLE) untuk mini thermal printer 58mm/80mm
                  </div>
                </div>
              </label>

              <label
                className={`min-h-[48px] px-4 py-3 rounded-lg border flex items-center gap-3 cursor-pointer transition-colors ${
                  config.mode === 'browser_kiosk'
                    ? 'border-2 border-[#2563EB] bg-[#EFF6FF] text-[#0F172A]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <input
                  type="radio"
                  name="printer-mode"
                  checked={config.mode === 'browser_kiosk'}
                  onChange={() => setMode('browser_kiosk')}
                  className="text-[#2563EB] focus:ring-[#2563EB]"
                />
                <Monitor className="w-4 h-4 text-[#2563EB] shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F172A]">
                    Browser Print / Driver OS (USB &amp; Bluetooth Classic)
                  </div>
                  <div className="text-xs text-[#475569]">
                    Menggunakan driver printer Windows/Android atau layanan print sistem
                  </div>
                </div>
              </label>

              <label
                className={`min-h-[48px] px-4 py-3 rounded-lg border flex items-center gap-3 cursor-pointer transition-colors ${
                  config.mode === 'RAWBT'
                    ? 'border-2 border-[#2563EB] bg-[#EFF6FF] text-[#0F172A]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <input
                  type="radio"
                  name="printer-mode"
                  value="RAWBT"
                  checked={config.mode === 'RAWBT'}
                  onChange={() => setMode('RAWBT')}
                  className="text-[#2563EB] focus:ring-[#2563EB]"
                />
                <Smartphone className="w-4 h-4 text-[#2563EB] shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F172A]">
                    Bluetooth Android (RawBT 1-Klik)
                  </div>
                  <div className="text-xs text-[#475569]">
                    Wajib install aplikasi RawBT di HP Android &amp; pasangkan printer Bluetooth
                  </div>
                </div>
              </label>

              <label
                className={`min-h-[48px] px-4 py-3 rounded-lg border flex items-center gap-3 cursor-pointer transition-colors ${
                  config.mode === 'HARDWARE_BRIDGE'
                    ? 'border-2 border-[#2563EB] bg-[#EFF6FF] text-[#0F172A]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <input
                  type="radio"
                  name="printer-mode"
                  value="HARDWARE_BRIDGE"
                  checked={config.mode === 'HARDWARE_BRIDGE'}
                  onChange={() => setMode('HARDWARE_BRIDGE')}
                  className="text-[#2563EB] focus:ring-[#2563EB]"
                />
                <Printer className="w-4 h-4 text-[#2563EB] shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F172A] flex flex-wrap items-center gap-2">
                    <span>Local Hardware Bridge (PC Loket — USB/LAN Otomatis)</span>
                    {isDesktop && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#DBEAFE] text-[#1D4ED8] border border-[#2563EB]/30">
                        Direkomendasikan di Desktop App
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#475569]">
                    Mencetak raw ESC/POS melalui layanan lokal Bridge (http://127.0.0.1:3001)
                    mengikuti printer aktif (USB Thermal / LAN TCP 9100).
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Panel Konfigurasi Local Hardware Bridge */}
          {isHardwareBridgeMode && (
            <div className="p-4 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF]/60 space-y-4">
              {/* Input URL Hardware Bridge */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="hardware-bridge-url-input"
                    className="block text-sm font-semibold text-[#0F172A]"
                  >
                    URL Local Hardware Bridge
                  </label>
                  {isDesktop && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FFFFFF] text-[#1D4ED8] border border-[#2563EB]/30">
                      Read-only (Desktop App)
                    </span>
                  )}
                </div>
                <input
                  id="hardware-bridge-url-input"
                  type="url"
                  readOnly={isDesktop}
                  value={isDesktop ? getHardwareBridgeBaseUrl() : bridgeUrlInput}
                  onChange={(e) => {
                    setBridgeUrlInput(e.target.value);
                    if (bridgeUrlError) {
                      setBridgeUrlError(null);
                    }
                  }}
                  placeholder={DEFAULT_BRIDGE_URL}
                  className={`w-full min-h-[44px] px-3.5 rounded-lg border font-mono-tabular text-sm font-semibold focus:outline-none ${
                    isDesktop
                      ? 'border-[#CBD5E1] bg-[#F1F5F9] text-[#475569] cursor-not-allowed'
                      : bridgeUrlError
                        ? 'border-[#DC2626] bg-[#FEF2F2] text-[#0F172A] focus:border-[#DC2626]'
                        : 'border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] focus:border-[#2563EB]'
                  }`}
                />
                {bridgeUrlError ? (
                  <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                    {bridgeUrlError}
                  </p>
                ) : (
                  <p className="text-xs text-[#1E3A8A]">
                    Default <code className="font-mono-tabular font-semibold">{DEFAULT_BRIDGE_URL}</code>. Disimpan lokal di perangkat ini tanpa konsumsi kuota database.
                  </p>
                )}
              </div>

              {/* Pilihan Format Kode Pindai (barcodeMode) */}
              <div className="space-y-2">
                <span className="block text-sm font-semibold text-[#0F172A]">
                  Format Kode Pindai di Karcis
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {BARCODE_MODE_OPTIONS.map((option) => {
                    const selected = activeBarcodeMode === option.value;
                    return (
                      <label
                        key={option.value}
                        className={`min-h-[48px] px-3 py-2.5 rounded-lg border flex items-start gap-2 cursor-pointer transition-colors ${
                          selected
                            ? 'border-2 border-[#2563EB] bg-[#FFFFFF] text-[#0F172A]'
                            : 'border-[#CBD5E1] bg-[#FFFFFF]/80 text-[#475569] hover:bg-[#FFFFFF]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="printer-barcode-mode"
                          value={option.value}
                          checked={selected}
                          onChange={() => setBarcodeMode(option.value)}
                          className="mt-1 text-[#2563EB] focus:ring-[#2563EB]"
                        />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1 text-xs font-bold text-[#0F172A]">
                            {option.value === 'qr' ? (
                              <QrCode className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                            ) : (
                              <ScanBarcode className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                            )}
                            <span className="truncate">{option.label}</span>
                          </span>
                          <span className="block text-[11px] text-[#475569] mt-0.5 leading-snug">
                            {option.description}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Status Koneksi Live Bridge */}
              <div className="p-3.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                    Status Koneksi Live Bridge
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleRefreshBridgeStatus()}
                    disabled={isRefreshingBridge}
                    className="min-h-[36px] px-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#EFF6FF] text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-[#2563EB] ${isRefreshingBridge ? 'animate-spin' : ''}`} />
                    <span>{isRefreshingBridge ? 'Memuat...' : 'Refresh Status'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="p-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] min-w-0">
                    <p className="text-[11px] font-semibold text-[#475569] flex items-center gap-1">
                      {bridgeWsState === 'connected' ? (
                        <Wifi className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                      ) : (
                        <WifiOff
                          className={`w-3.5 h-3.5 shrink-0 ${
                            bridgeWsState === 'connecting' ? 'text-[#D97706]' : 'text-[#DC2626]'
                          }`}
                        />
                      )}
                      <span>WebSocket</span>
                    </p>
                    <p
                      className={`text-xs font-bold mt-1 ${
                        bridgeWsState === 'connected'
                          ? 'text-[#15803D]'
                          : bridgeWsState === 'connecting'
                            ? 'text-[#B45309]'
                            : 'text-[#DC2626]'
                      }`}
                    >
                      {wsLabel}
                    </p>
                  </div>

                  <div className="p-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] min-w-0">
                    <p className="text-[11px] font-semibold text-[#475569] flex items-center gap-1">
                      <Cpu
                        className={`w-3.5 h-3.5 shrink-0 ${
                          arduinoConnected ? 'text-[#16A34A]' : 'text-[#D97706]'
                        }`}
                      />
                      <span>Arduino COM Port</span>
                    </p>
                    <p
                      className={`text-xs font-bold mt-1 truncate ${
                        arduinoConnected ? 'text-[#15803D]' : 'text-[#B45309]'
                      }`}
                    >
                      {arduinoPortLabel}
                    </p>
                  </div>

                  <div className="p-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] min-w-0">
                    <p className="text-[11px] font-semibold text-[#475569] flex items-center gap-1">
                      <Printer className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                      <span>Printer Aktif</span>
                    </p>
                    <p
                      className="text-xs font-bold text-[#0F172A] mt-1 break-words"
                      title={bridgePrinterLabel}
                    >
                      {bridgePrinterLabel}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleTestBridgePrint()}
                  disabled={isTestingBridge}
                  className="w-full min-h-[44px] px-4 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  <Printer className="w-4 h-4 shrink-0" />
                  <span>
                    {isTestingBridge
                      ? 'Menguji Koneksi & Mencetak...'
                      : 'Tes Koneksi & Cetak Karcis via Bridge'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Info Panel Mode RawBT */}
          {isRawBtMode && (
            <div className="space-y-2.5">
              <div className="p-4 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] text-xs text-[#1E3A8A] leading-relaxed">
                <p className="font-bold text-sm text-[#0F172A] mb-1">
                  Cetak Instan 1-Klik Offline (RawBT ESC/POS)
                </p>
                <p>
                  Mendukung printer thermal Bluetooth Classic/SPP &amp; BLE (58mm/80mm) di HP
                  Android tanpa dialog Browser Print dan bekerja 100% offline melalui jembatan{' '}
                  <code className="font-mono-tabular font-semibold">rawbt:base64</code>.
                </p>
              </div>
              {!isAndroid && (
                <div className="p-3.5 rounded-lg border border-[#D97706]/50 bg-[#FEF3C7] text-xs text-[#78350F] flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
                  <span>
                    Perangkat ini terdeteksi bukan HP Android. Anda tetap dapat menyimpan preferensi
                    ini, namun eksekusi cetak RawBT hanya aktif saat dibuka di HP Android.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Panel Hubungkan Perangkat untuk WebUSB / Bluetooth */}
          {isDirectMode && (
            <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#475569]">Status Perangkat</p>
                <p className="text-sm font-bold text-[#0F172A] mt-0.5 flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      isDeviceConnected ? 'bg-[#16A34A]' : 'bg-[#D97706]'
                    }`}
                  />
                  <span>
                    {isDeviceConnected && activeDeviceLabel
                      ? `Terhubung: ${activeDeviceLabel}`
                      : 'Belum terhubung — klik Hubungkan Printer'}
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleConnectDevice()}
                  disabled={isConnecting}
                  className="min-h-[44px] px-4 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                >
                  <Link2 className="w-4 h-4" />
                  <span>{isConnecting ? 'Menghubungkan...' : 'Hubungkan Printer'}</span>
                </button>
                {isDeviceConnected && (
                  <button
                    type="button"
                    onClick={() => void handleDisconnectDevice()}
                    className="min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#FEF2F2] text-xs font-semibold text-[#DC2626] inline-flex items-center gap-1"
                  >
                    <Unplug className="w-4 h-4" />
                    <span>Putuskan</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Lebar Kertas */}
          <div>
            <span className="block text-sm font-semibold text-[#0F172A] mb-2">Lebar Kertas</span>
            <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 gap-1">
              {(['58mm', '80mm'] as const).map((width) => {
                const selected = config.paperWidth === width;
                return (
                  <button
                    key={width}
                    type="button"
                    onClick={() => setPaperWidth(width)}
                    className={`min-h-[44px] px-5 rounded-md font-mono-tabular text-sm transition-colors ${
                      selected
                        ? 'bg-[#2563EB] text-white font-bold'
                        : 'text-[#475569] font-medium hover:text-[#0F172A]'
                    }`}
                  >
                    {width}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Kode Prefix Perangkat */}
          <div>
            <label
              htmlFor="device-prefix-input"
              className="block text-sm font-semibold text-[#0F172A] mb-1.5"
            >
              Kode Prefix Perangkat (2 Angka: 11–99)
            </label>
            <input
              id="device-prefix-input"
              type="text"
              inputMode="numeric"
              maxLength={2}
              value={devicePrefixInput}
              onChange={(e) => {
                const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 2);
                setDevicePrefixInput(digitsOnly);
                if (digitsOnly.length === 0 || !isValidDevicePrefix(digitsOnly)) {
                  setPrefixError(
                    'Kode prefix harus 2 digit angka 1–9 tanpa angka 0 (contoh: 11 untuk Pos 1, 12 untuk Pos 2).'
                  );
                } else {
                  setPrefixError(null);
                }
              }}
              placeholder="11"
              className={`w-full sm:w-40 min-h-[44px] px-3.5 rounded-lg border font-mono-tabular text-base font-bold tracking-widest text-[#0F172A] focus:outline-none ${
                prefixError
                  ? 'border-[#DC2626] bg-[#FEF2F2] focus:border-[#DC2626]'
                  : 'border-[#E2E8F0] bg-[#FFFFFF] focus:border-[#2563EB]'
              }`}
            />
            <p className="text-xs text-[#475569] mt-1.5">
              Menentukan 2 digit awal nomor karcis 6 digit di perangkat ini (Pos 1 = 11, Pos 2 =
              12, tanpa angka 0).
            </p>
            {prefixError && (
              <p role="alert" className="text-xs font-semibold text-[#DC2626] mt-1">
                {prefixError}
              </p>
            )}
          </div>

          {/* Nama Tempat Wisata */}
          <div>
            <label
              htmlFor="printer-venue-name"
              className="block text-sm font-semibold text-[#0F172A] mb-1.5"
            >
              Nama Tempat Wisata
            </label>
            <input
              id="printer-venue-name"
              type="text"
              value={config.venueName}
              onChange={(e) => setConfig((prev) => ({ ...prev, venueName: e.target.value }))}
              placeholder="WISATA ALAM TELAGA BIRU"
              className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          {/* Pesan Footer Karcis */}
          <div>
            <label
              htmlFor="printer-footer-msg"
              className="block text-sm font-semibold text-[#0F172A] mb-1.5"
            >
              Pesan Footer Karcis
            </label>
            <input
              id="printer-footer-msg"
              type="text"
              value={config.footerMessage}
              onChange={(e) => setConfig((prev) => ({ ...prev, footerMessage: e.target.value }))}
              placeholder="Terima kasih atas kunjungan Anda. Simpan karcis ini."
              className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>Simpan Konfigurasi</span>
            </button>

            <button
              type="button"
              onClick={() => void handleTestPrint()}
              disabled={isPrinting}
              className="min-h-[44px] px-5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
            >
              <Printer className="w-4 h-4 text-[#2563EB]" />
              <span>{isPrinting ? 'Mencetak...' : 'Tes Cetak Karcis'}</span>
            </button>
          </div>
        </form>

        {/* Kanan: Preview Struk Thermal Hitam-Putih Bergerigi */}
        <div className="lg:col-span-5 min-w-0 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-4 sm:p-6 flex flex-col items-center">
          <div className="w-full flex items-center justify-between mb-4">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
              Preview Struk Thermal
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E2E8F0] font-mono-tabular text-xs font-bold text-[#0F172A]">
              {config.paperWidth}
            </span>
          </div>

          <div
            className={`w-full ${
              config.paperWidth === '80mm' ? 'max-w-[320px]' : 'max-w-[260px]'
            } transition-all duration-150 drop-shadow-sm`}
          >
            <div className="thermal-edge-top" />
            <div className="bg-[#FFFFFF] px-4 py-5 font-mono-tabular text-[#0F172A] text-xs leading-relaxed border-x border-[#E2E8F0]">
              {/* 1. Header */}
              <div className="text-center border-b-2 border-solid border-[#0F172A] pb-3 mb-3">
                <p className="font-bold text-sm tracking-tight uppercase">
                  {config.venueName.trim() || 'NAMA TEMPAT WISATA'}
                </p>
                <p className="text-[11px] text-[#475569] mt-0.5">KARCIS PARKIR RESMI</p>
              </div>

              {/* 2. Hero Block — Nomor Karcis */}
              <div className="text-center border-b-2 border-solid border-[#0F172A] pb-3.5 mb-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.25em] pl-[0.25em] text-[#475569] mb-1.5">
                  NO. KARCIS
                </p>
                <p
                  className={
                    config.paperWidth === '80mm'
                      ? 'text-4xl font-mono font-extrabold tracking-[0.18em] pl-[0.18em] leading-none whitespace-nowrap tabular-nums text-[#0F172A]'
                      : 'text-3xl font-mono font-extrabold tracking-[0.12em] pl-[0.12em] leading-none whitespace-nowrap tabular-nums text-[#0F172A]'
                  }
                >
                  {sampleTicket.ticketNumber}
                </p>
                {showQrPreview && (
                  <div
                    className="mt-2.5 flex justify-center bg-[#FFFFFF]"
                    dangerouslySetInnerHTML={{ __html: previewQrSvg }}
                  />
                )}
                {showCode128Preview && (
                  <div className="mt-2.5 flex flex-col items-center bg-[#FFFFFF] px-1">
                    <svg
                      role="img"
                      aria-label={`Barcode Code 128 ${sampleTicket.ticketNumber}`}
                      viewBox={`0 0 ${previewCode128.totalWidth} 44`}
                      preserveAspectRatio="none"
                      className="w-full max-w-[200px] h-11 bg-[#FFFFFF]"
                    >
                      {previewCode128.bars.map((bar) => (
                        <rect
                          key={bar.x}
                          x={bar.x}
                          y={0}
                          width={bar.width}
                          height={44}
                          fill="#000000"
                        />
                      ))}
                    </svg>
                    <span className="mt-1 font-mono-tabular text-[11px] font-bold tracking-[0.2em] pl-[0.2em] text-[#0F172A]">
                      {sampleTicket.ticketNumber}
                    </span>
                  </div>
                )}
              </div>

              {/* 3. Blok Detail Kendaraan */}
              <div className="space-y-1.5 border-b border-dashed border-[#475569] pb-3 mb-3">
                <div className="flex justify-between gap-2">
                  <span className="text-[#475569]">Plat Nomor</span>
                  <span className="font-bold uppercase">{sampleTicket.plateNumber}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#475569]">Kendaraan</span>
                  <span>{sampleTicket.vehicleName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#475569]">Jam Masuk</span>
                  <span>{sampleTicket.entryTimeFormatted}</span>
                </div>
              </div>

              {/* 4. Blok Tarif */}
              <div className="flex justify-between items-center font-bold text-sm border-b border-dashed border-[#475569] pb-3 mb-3">
                <span>TARIF</span>
                <span>
                  {sampleTicket.isVip ? 'GRATIS / VIP' : formatRupiahPlain(sampleTicket.amount)}
                </span>
              </div>

              {/* 5. Footer */}
              <div className="text-center pt-0.5">
                <p className="text-[11px] leading-snug">
                  {config.footerMessage.trim() || 'Terima kasih atas kunjungan Anda.'}
                </p>
              </div>
            </div>
            <div className="thermal-edge-bottom" />
          </div>
        </div>
      </div>
    </section>
  );
};
