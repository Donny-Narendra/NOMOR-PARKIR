import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  CheckCircle2,
  Link2,
  Monitor,
  Printer,
  Save,
  Smartphone,
  Unplug,
  Usb,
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
import { isDesktopApp } from '../../lib/hardwareBridge';
import { formatRupiahPlain, type PrintableTicketData } from '../../lib/thermalEscPos';
import {
  getOrCreateDevicePrefix,
  isValidDevicePrefix,
  setDevicePrefix,
} from '../../utils/devicePrefix';
import { isAndroidDevice } from '../../utils/rawbtPrinter';
import { buildQrCodeSvgString } from '../../utils/qrCodeSvg';
import type { PrinterPaperWidth, PrinterPrintMode, ThermalPrinterConfig } from '../../types/domain';

const SAMPLE_TICKET_BASE: Omit<PrintableTicketData, 'ticketNumber'> = {
  plateNumber: 'B 1234 XYZ',
  vehicleName: 'Mobil Pribadi',
  entryTimeFormatted: '10/12/26 08.48 WIB',
  amount: 5000,
};

export const PrinterConfigTab: React.FC = () => {
  const isDesktop = isDesktopApp();
  const [wasWebUsbAutoRedirected] = useState<boolean>(() => hasSavedWebUsbModeOnDesktop());
  const [config, setConfig] = useState<ThermalPrinterConfig>(() => loadPrinterConfig());
  const [devicePrefixInput, setDevicePrefixInput] = useState<string>(() =>
    getOrCreateDevicePrefix()
  );
  const [prefixError, setPrefixError] = useState<string | null>(null);
  const [connStatus, setConnStatus] = useState<ConnectedPrinterStatus>(() =>
    getConnectedPrinterStatus()
  );
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  useEffect(() => {
    if (wasWebUsbAutoRedirected) {
      savePrinterConfig(config);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wasWebUsbAutoRedirected]);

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

  const refreshStatus = (): void => {
    setConnStatus(getConnectedPrinterStatus());
  };

  const validateAndPersistSettings = (): boolean => {
    const trimmed = devicePrefixInput.trim();
    if (!isValidDevicePrefix(trimmed)) {
      const msg =
        'Kode prefix harus 2 digit angka 1–9 tanpa angka 0 (contoh: 11 untuk Pos 1, 12 untuk Pos 2).';
      setPrefixError(msg);
      setFeedback({ ok: false, text: msg });
      return false;
    }
    const savedPrefix = setDevicePrefix(trimmed);
    setDevicePrefixInput(savedPrefix);
    setPrefixError(null);
    savePrinterConfig(config);
    return true;
  };

  const handleSave = (e: React.FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (!validateAndPersistSettings()) {
      return;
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
    if (!validateAndPersistSettings()) {
      return;
    }
    setIsPrinting(true);
    setFeedback(null);
    try {
      const result = await printParkingTicket(sampleTicket, config);
      refreshStatus();
      setFeedback({ ok: result.ok, text: result.message });
    } finally {
      setIsPrinting(false);
    }
  };

  const setMode = (mode: PrinterPrintMode): void => {
    if (isDesktop && mode === 'webusb') {
      setConfig((prev) => ({ ...prev, mode: 'local_bridge' }));
      setFeedback({
        ok: false,
        text: 'Mode USB Direct (WebUSB) tidak tersedia di NOMOR-PARKIR Desktop. Gunakan Local Hardware Bridge (127.0.0.1:3001) dan pilih printer USB di ikon System Tray → Pengaturan Lokal & PIN.',
      });
      return;
    }
    setConfig((prev) => ({ ...prev, mode }));
  };

  const setPaperWidth = (paperWidth: PrinterPaperWidth): void => {
    setConfig((prev) => ({ ...prev, paperWidth }));
  };

  const isDirectMode = config.mode === 'webusb' || config.mode === 'bluetooth';
  const isRawBtMode = config.mode === 'RAWBT';
  const isLocalBridgeMode = config.mode === 'local_bridge';
  const isAndroid = isAndroidDevice();
  const activeDeviceLabel =
    config.mode === 'webusb'
      ? connStatus.usbLabel
      : config.mode === 'bluetooth'
        ? connStatus.bluetoothLabel
        : config.mode === 'local_bridge'
          ? 'Local Hardware Bridge (127.0.0.1:3001)'
          : 'Driver OS / Browser Print';
  const isDeviceConnected =
    config.mode === 'webusb'
      ? connStatus.usbConnected
      : config.mode === 'bluetooth'
        ? connStatus.bluetoothConnected
        : true;

  return (
    <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
      <div className="px-6 py-5 border-b border-[#E2E8F0]">
        <h2 className="font-headline text-lg font-bold text-[#0F172A]">
          Konfigurasi Printer Thermal
        </h2>
        <p className="text-sm text-[#475569] mt-0.5">
          Pilih koneksi USB Direct (Desktop), Bluetooth Mini Printer (Desktop &amp; Android), atau
          Browser Print.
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
                <strong>Local Hardware Bridge (127.0.0.1:3001)</strong>. Pilih printer USB Anda
                melalui ikon <strong>System Tray → Pengaturan Lokal &amp; PIN</strong>.
              </span>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`p-3.5 rounded-lg border text-sm font-medium flex items-center gap-2.5 ${
                feedback.ok
                  ? 'border-[#16A34A]/40 bg-[#DCFCE7] text-[#14532D]'
                  : 'border-[#D97706]/50 bg-[#FEF3C7] text-[#78350F]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback.text}</span>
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
                <div>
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
                <div>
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
                <div>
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
                  config.mode === 'local_bridge'
                    ? 'border-2 border-[#2563EB] bg-[#EFF6FF] text-[#0F172A]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <input
                  type="radio"
                  name="printer-mode"
                  value="local_bridge"
                  checked={config.mode === 'local_bridge'}
                  onChange={() => setMode('local_bridge')}
                  className="text-[#2563EB] focus:ring-[#2563EB]"
                />
                <Printer className="w-4 h-4 text-[#2563EB] shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[#0F172A] flex flex-wrap items-center gap-2">
                    <span>Local Hardware Bridge (Desktop / 127.0.0.1:3001)</span>
                    {isDesktop && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#DBEAFE] text-[#1D4ED8] border border-[#2563EB]/30">
                        Direkomendasikan di Desktop App
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#475569]">
                    Cetak langsung via NOMOR-PARKIR Desktop / Bridge (USB Windows, LAN TCP 9100,
                    atau Simulator) + kontrol portal Arduino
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
                <div>
                  <div className="text-sm font-semibold text-[#0F172A]">
                    Bluetooth Android (RawBT 1-Klik)
                  </div>
                  <div className="text-xs text-[#475569]">
                    Wajib install aplikasi RawBT di HP Android &amp; pasangkan printer Bluetooth
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Info Panel Mode Local Bridge */}
          {isLocalBridgeMode && (
            <div className="p-4 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] text-xs text-[#1E3A8A] leading-relaxed">
              <p className="font-bold text-sm text-[#0F172A] mb-1">
                Terhubung ke Local Hardware Bridge (127.0.0.1:3001)
              </p>
              <p>
                Pemilihan printer USB Windows, IP Printer LAN (TCP 9100), maupun Simulator diatur
                melalui menu <strong>Pengaturan Lokal &amp; PIN</strong> pada ikon System Tray
                aplikasi Desktop (atau Panel Uji Meja).
              </p>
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
                <div
                  className="mt-2.5 flex justify-center bg-[#FFFFFF]"
                  dangerouslySetInnerHTML={{ __html: previewQrSvg }}
                />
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
