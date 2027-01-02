import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Cpu,
  DoorOpen,
  ExternalLink,
  Gamepad2,
  Keyboard,
  Maximize2,
  Monitor,
  Moon,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Ticket,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { api, ApiClientError } from '../../lib/api';
import {
  loadPrinterConfig,
  PRINTER_CONFIG_CHANGED_EVENT,
  savePrinterConfig,
} from '../../lib/printer';
import { getCachedActiveVehicles, refreshVehiclesCacheFromApi } from '../../lib/vehicleCache';
import {
  disconnectBridge,
  ensureBridgeConnected,
  fetchBridgeStatus,
  getHardwareBridgeBaseUrl,
  openEntryGate,
  openExitGate,
  shouldAutoConnectBridge,
  subscribeBridgeStatus,
  testBridgePrint,
  type BridgeConnectionState,
} from '../../services/hardwareBridgeClient';
import type {
  DeviceOperationalMode,
  DispenserDeviceConfig,
  DispenserLaneMode,
  HardwareBridgeStatus,
  UserRole,
  VehicleType,
} from '../../types/domain';
import { getOrCreateDevicePrefix } from '../../utils/devicePrefix';
import {
  clampAutoGateCooldownSeconds,
  clampCooldownSeconds,
  clampPaperRollCapacity,
  getPaperRollRemaining,
  isPaperRollLow,
  loadCachedLostTicketFine,
  loadDispenserConfig,
  MAX_LOST_TICKET_FINE,
  resetPaperRollCounter,
  saveCachedLostTicketFine,
  saveDispenserConfig,
} from '../../utils/dispenserConfig';
import { playTestButtonBeep, testDispenserVoiceFeedback } from '../../utils/kioskAudio';

interface DispenserConfigTabProps {
  userRole: UserRole;
  onConfigSaved?: (config: DispenserDeviceConfig) => void;
  onOpenDispenserKiosk?: () => void;
  onOpenPrinterTab?: () => void;
}

interface FeedbackBanner {
  ok: boolean;
  text: string;
}

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

function isInteractiveFormTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName.toUpperCase();
  if (tagName === 'INPUT' || tagName === 'SELECT' || tagName === 'TEXTAREA' || tagName === 'OPTION') {
    return true;
  }
  const closestButton = target.closest('button, a');
  if (closestButton && closestButton.getAttribute('data-button-tester') !== 'true') {
    return true;
  }
  return false;
}

function formatBridgePrinterLabel(status: HardwareBridgeStatus | null): string {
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

type DiagnosticActionKey = 'ch1' | 'ch2' | 'print';

export const DispenserConfigTab: React.FC<DispenserConfigTabProps> = ({
  userRole,
  onConfigSaved,
  onOpenDispenserKiosk,
  onOpenPrinterTab,
}) => {
  const isAdmin = userRole === 'ADMIN';

  const [config, setConfig] = useState<DispenserDeviceConfig>(() => loadDispenserConfig());
  const [cooldownInput, setCooldownInput] = useState<string>(() =>
    String(loadDispenserConfig().cooldownSeconds)
  );
  const [autoGateCooldownInput, setAutoGateCooldownInput] = useState<string>(() =>
    String(loadDispenserConfig().autoGateCooldownSeconds)
  );
  const [paperCapacityInput, setPaperCapacityInput] = useState<string>(() =>
    String(loadDispenserConfig().paperRollCapacity)
  );
  const [activeBridgeUrl, setActiveBridgeUrl] = useState<string>(() =>
    getHardwareBridgeBaseUrl()
  );
  const [bridgeWsState, setBridgeWsState] = useState<BridgeConnectionState>('disconnected');
  const [bridgeStatus, setBridgeStatus] = useState<HardwareBridgeStatus | null>(null);
  const [isRefreshingBridge, setIsRefreshingBridge] = useState<boolean>(false);
  const [diagnosticBusy, setDiagnosticBusy] = useState<DiagnosticActionKey | null>(null);
  const [diagnosticFeedback, setDiagnosticFeedback] = useState<FeedbackBanner | null>(null);
  const [vehicles, setVehicles] = useState<VehicleType[]>([]);
  const [isLoadingVehicles, setIsLoadingVehicles] = useState<boolean>(true);
  const [deviceFeedback, setDeviceFeedback] = useState<FeedbackBanner | null>(null);

  // Pengaturan Global Denda Karcis Hilang (D1 app_settings)
  const [lostTicketFineInput, setLostTicketFineInput] = useState<string>(() =>
    String(loadCachedLostTicketFine())
  );
  const [isLoadingSettings, setIsLoadingSettings] = useState<boolean>(true);
  const [isSavingFine, setIsSavingFine] = useState<boolean>(false);
  const [fineFeedback, setFineFeedback] = useState<FeedbackBanner | null>(null);

  // Panel Uji Tombol Fisik (Keyboard + USB Arcade Encoder Gamepad API)
  const [isTesterArmed, setIsTesterArmed] = useState<boolean>(true);
  const [isLampLit, setIsLampLit] = useState<boolean>(false);
  const [lastInputLabel, setLastInputLabel] = useState<string>('Menunggu input uji...');
  const [testPressCount, setTestPressCount] = useState<number>(0);
  const [connectedGamepadNames, setConnectedGamepadNames] = useState<string[]>([]);

  const pressedKeysRef = useRef<Set<string>>(new Set());
  const prevGamepadButtonsRef = useRef<Map<string, boolean>>(new Map());
  const currentGamepadNamesRef = useRef<string>('');
  const anyGamepadButtonHeldRef = useRef<boolean>(false);

  // Muat daftar kendaraan aktif 1x saat mount (tanpa polling)
  useEffect(() => {
    let active = true;

    const loadVehiclesOnce = async (): Promise<void> => {
      setIsLoadingVehicles(true);
      try {
        const cached = await getCachedActiveVehicles();
        if (active && cached.length > 0) {
          setVehicles(cached);
        }
        if (typeof navigator === 'undefined' || navigator.onLine) {
          const fresh = await refreshVehiclesCacheFromApi();
          if (active) {
            setVehicles(
              fresh
                .filter((v) => v.is_active === 1)
                .sort((a, b) => a.shortcut_key.localeCompare(b.shortcut_key))
            );
          }
        }
      } catch {
        // Pertahankan cache lokal saat offline
      } finally {
        if (active) {
          setIsLoadingVehicles(false);
        }
      }
    };

    void loadVehiclesOnce();

    return () => {
      active = false;
    };
  }, []);

  // Muat global lost_ticket_fine 1x saat mount (tanpa polling)
  useEffect(() => {
    let active = true;

    const loadGlobalSettingsOnce = async (): Promise<void> => {
      setIsLoadingSettings(true);
      try {
        const res = await api.settings.get();
        saveCachedLostTicketFine(res.lost_ticket_fine);
        if (active) {
          setLostTicketFineInput(String(res.lost_ticket_fine));
        }
      } catch {
        // Gunakan cache lokal saat offline atau gagal muat awal
        if (active) {
          setLostTicketFineInput(String(loadCachedLostTicketFine()));
        }
      } finally {
        if (active) {
          setIsLoadingSettings(false);
        }
      }
    };

    void loadGlobalSettingsOnce();

    return () => {
      active = false;
    };
  }, []);

  // Pantau URL Bridge & status live WebSocket saat Mode 3 (AUTO_GATE_BRIDGE) dipilih
  useEffect(() => {
    const syncUrl = (): void => {
      setActiveBridgeUrl(getHardwareBridgeBaseUrl());
    };
    syncUrl();
    window.addEventListener(PRINTER_CONFIG_CHANGED_EVENT, syncUrl);
    return () => {
      window.removeEventListener(PRINTER_CONFIG_CHANGED_EVENT, syncUrl);
    };
  }, []);

  useEffect(() => {
    if (config.deviceMode !== 'AUTO_GATE_BRIDGE') {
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
  }, [config.deviceMode]);

  const syncLampState = useCallback((): void => {
    const stillHeld = pressedKeysRef.current.size > 0 || anyGamepadButtonHeldRef.current;
    setIsLampLit(stillHeld);
  }, []);

  const triggerVirtualButtonPress = useCallback((sourceLabel: string): void => {
    setIsLampLit(true);
    setLastInputLabel(sourceLabel);
    setTestPressCount((prev) => prev + 1);
    playTestButtonBeep();
  }, []);

  // Listener Keyboard untuk Panel Uji Tombol Fisik (hanya saat mode DISPENSER & tester aktif)
  useEffect(() => {
    if (config.deviceMode !== 'DISPENSER' || !isTesterArmed) {
      pressedKeysRef.current.clear();
      if (!anyGamepadButtonHeldRef.current) {
        setIsLampLit(false);
      }
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' && event.code !== 'Space' && event.key !== ' ') {
        return;
      }
      if (isInteractiveFormTarget(event.target)) {
        return;
      }

      const keyId = event.key === 'Enter' ? 'Enter' : 'Space';
      if (keyId === 'Space') {
        event.preventDefault();
      }
      if (event.repeat || pressedKeysRef.current.has(keyId)) {
        return;
      }

      pressedKeysRef.current.add(keyId);
      triggerVirtualButtonPress(keyId === 'Enter' ? 'Keyboard: Enter' : 'Keyboard: Spasi');
    };

    const handleKeyUp = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' && event.code !== 'Space' && event.key !== ' ') {
        return;
      }
      const keyId = event.key === 'Enter' ? 'Enter' : 'Space';
      if (pressedKeysRef.current.delete(keyId)) {
        syncLampState();
      }
    };

    const handleWindowBlur = (): void => {
      if (pressedKeysRef.current.size > 0) {
        pressedKeysRef.current.clear();
        syncLampState();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [config.deviceMode, isTesterArmed, syncLampState, triggerVirtualButtonPress]);

  // Gamepad API via requestAnimationFrame (tanpa setInterval API polling)
  useEffect(() => {
    if (config.deviceMode !== 'DISPENSER' || !isTesterArmed) {
      prevGamepadButtonsRef.current.clear();
      anyGamepadButtonHeldRef.current = false;
      return;
    }
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }

    let rafId = 0;
    let isDisposed = false;

    const scanGamepads = (): void => {
      if (isDisposed) {
        return;
      }

      const pads = navigator.getGamepads();
      const activeNames: string[] = [];
      const activeKeys = new Set<string>();
      let anyHeldNow = false;
      let newPressLabel: string | null = null;

      for (let padIndex = 0; padIndex < pads.length; padIndex += 1) {
        const pad = pads[padIndex];
        if (!pad || !pad.connected) {
          continue;
        }
        const padName = pad.id.trim() || `USB Gamepad #${padIndex + 1}`;
        activeNames.push(padName);

        for (let btnIndex = 0; btnIndex < pad.buttons.length; btnIndex += 1) {
          const button = pad.buttons[btnIndex];
          const isPressed = Boolean(button?.pressed);
          const stateKey = `${padIndex}:${btnIndex}`;
          activeKeys.add(stateKey);

          const wasPressed = prevGamepadButtonsRef.current.get(stateKey) ?? false;
          if (isPressed) {
            anyHeldNow = true;
            if (!wasPressed && newPressLabel === null) {
              newPressLabel = `USB Arcade Encoder: Tombol #${btnIndex + 1}`;
            }
          }
          prevGamepadButtonsRef.current.set(stateKey, isPressed);
        }
      }

      // Bersihkan tombol dari gamepad yang terputus
      for (const existingKey of Array.from(prevGamepadButtonsRef.current.keys())) {
        if (!activeKeys.has(existingKey)) {
          prevGamepadButtonsRef.current.delete(existingKey);
        }
      }

      const joinedNames = activeNames.join('|');
      if (joinedNames !== currentGamepadNamesRef.current) {
        currentGamepadNamesRef.current = joinedNames;
        setConnectedGamepadNames(activeNames);
      }

      const prevHeld = anyGamepadButtonHeldRef.current;
      anyGamepadButtonHeldRef.current = anyHeldNow;

      if (newPressLabel !== null) {
        triggerVirtualButtonPress(newPressLabel);
      } else if (prevHeld && !anyHeldNow) {
        syncLampState();
      }

      rafId = window.requestAnimationFrame(scanGamepads);
    };

    rafId = window.requestAnimationFrame(scanGamepads);

    return () => {
      isDisposed = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [config.deviceMode, isTesterArmed, syncLampState, triggerVirtualButtonPress]);

  const parsedCooldown = useMemo(() => {
    const numeric = Number.parseInt(cooldownInput, 10);
    return clampCooldownSeconds(Number.isFinite(numeric) ? numeric : config.cooldownSeconds);
  }, [cooldownInput, config.cooldownSeconds]);

  const parsedAutoGateCooldown = useMemo(() => {
    const numeric = Number.parseInt(autoGateCooldownInput, 10);
    return clampAutoGateCooldownSeconds(
      Number.isFinite(numeric) ? numeric : config.autoGateCooldownSeconds
    );
  }, [autoGateCooldownInput, config.autoGateCooldownSeconds]);

  const parsedPaperCapacity = useMemo(() => {
    const numeric = Number.parseInt(paperCapacityInput, 10);
    return clampPaperRollCapacity(Number.isFinite(numeric) ? numeric : config.paperRollCapacity);
  }, [paperCapacityInput, config.paperRollCapacity]);

  const paperRemaining = useMemo(
    () =>
      getPaperRollRemaining({
        paperRollCapacity: parsedPaperCapacity,
        paperRollUsed: config.paperRollUsed,
      }),
    [parsedPaperCapacity, config.paperRollUsed]
  );

  const paperPercentage = useMemo(() => {
    if (parsedPaperCapacity <= 0) {
      return 0;
    }
    return Math.min(100, Math.max(0, Math.round((paperRemaining / parsedPaperCapacity) * 100)));
  }, [paperRemaining, parsedPaperCapacity]);

  const paperLow = useMemo(
    () =>
      isPaperRollLow({
        paperRollCapacity: parsedPaperCapacity,
        paperRollUsed: config.paperRollUsed,
      }),
    [parsedPaperCapacity, config.paperRollUsed]
  );

  const paperBarColorClass = paperLow
    ? 'bg-[#DC2626]'
    : paperPercentage < 20
      ? 'bg-[#D97706]'
      : 'bg-[#16A34A]';

  const buildValidatedDeviceConfig = (): DispenserDeviceConfig | null => {
    const rawCooldown = Number.parseInt(cooldownInput.trim(), 10);
    const nextCooldown = clampCooldownSeconds(rawCooldown);
    const rawAutoGateCooldown = Number.parseInt(autoGateCooldownInput.trim(), 10);
    const nextAutoGateCooldown = clampAutoGateCooldownSeconds(rawAutoGateCooldown);
    const rawCapacity = Number.parseInt(paperCapacityInput.trim(), 10);
    const nextCapacity = clampPaperRollCapacity(rawCapacity);

    if (config.deviceMode === 'DISPENSER' && config.laneMode === 'OPTION_B_LOCKED') {
      const hasValidVehicle =
        config.lockedVehicleTypeId !== null &&
        vehicles.some((v) => v.id === config.lockedVehicleTypeId);
      if (!hasValidVehicle) {
        setDeviceFeedback({
          ok: false,
          text: 'Pilih kategori kendaraan aktif untuk Jalur Terkunci (Opsi B) sebelum menyimpan.',
        });
        return null;
      }
    }

    const saved = saveDispenserConfig({
      ...config,
      cooldownSeconds: nextCooldown,
      autoGateCooldownSeconds: nextAutoGateCooldown,
      paperRollCapacity: nextCapacity,
    });

    if (saved.deviceMode === 'AUTO_GATE_BRIDGE') {
      if (saved.autoUseBridgePrinter) {
        const currentPrinter = loadPrinterConfig();
        if (currentPrinter.mode !== 'HARDWARE_BRIDGE') {
          savePrinterConfig({
            ...currentPrinter,
            mode: 'HARDWARE_BRIDGE',
          });
        }
      }
      ensureBridgeConnected();
      setActiveBridgeUrl(getHardwareBridgeBaseUrl());
    }

    setConfig(saved);
    setCooldownInput(String(saved.cooldownSeconds));
    setAutoGateCooldownInput(String(saved.autoGateCooldownSeconds));
    setPaperCapacityInput(String(saved.paperRollCapacity));
    onConfigSaved?.(saved);
    return saved;
  };

  const handleSaveDeviceConfig = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const saved = buildValidatedDeviceConfig();
    if (!saved) {
      return;
    }
    setDeviceFeedback({
      ok: true,
      text:
        saved.deviceMode === 'AUTO_GATE_BRIDGE'
          ? saved.autoUseBridgePrinter
            ? 'Mode Gerbang Otomatis Terpadu (1 PC Loket) disimpan & printer lokal disinkronkan ke Local Hardware Bridge.'
            : 'Mode Gerbang Otomatis Terpadu (1 PC Loket) berhasil disimpan di perangkat ini.'
          : saved.deviceMode === 'DISPENSER'
            ? 'Konfigurasi Mode Dispenser berhasil disimpan di perangkat ini.'
            : 'Perangkat diatur ke Mode Petugas (Pos Manual) dan disimpan secara lokal.',
    });
  };

  const handleRefreshBridgeStatus = async (): Promise<void> => {
    setIsRefreshingBridge(true);
    setDiagnosticFeedback(null);
    try {
      const fresh = await fetchBridgeStatus();
      if (fresh) {
        setBridgeStatus(fresh);
        setDiagnosticFeedback({
          ok: true,
          text: `Status Bridge diperbarui (${formatBridgePrinterLabel(fresh)}).`,
        });
      } else {
        setDiagnosticFeedback({
          ok: false,
          text: 'Local Hardware Bridge belum merespons. Pastikan layanan Bridge aktif.',
        });
      }
    } finally {
      setIsRefreshingBridge(false);
    }
  };

  const handleDiagnosticAction = async (action: DiagnosticActionKey): Promise<void> => {
    setDiagnosticBusy(action);
    setDiagnosticFeedback(null);
    try {
      if (action === 'ch1') {
        const res = await openEntryGate();
        setDiagnosticFeedback({ ok: res.ok, text: res.message });
      } else if (action === 'ch2') {
        const res = await openExitGate();
        setDiagnosticFeedback({ ok: res.ok, text: res.message });
      } else {
        const printerCfg = loadPrinterConfig();
        const res = await testBridgePrint({
          siteName: printerCfg.venueName,
          footerMessage: printerCfg.footerMessage,
          barcodeMode: printerCfg.barcodeMode ?? 'qr',
          ticketNumber: `${getOrCreateDevicePrefix()}9999`,
        });
        setDiagnosticFeedback({ ok: res.ok, text: res.message });
      }
    } finally {
      setDiagnosticBusy(null);
    }
  };

  const handleLaunchDispenserKiosk = (): void => {
    const saved = buildValidatedDeviceConfig();
    if (!saved) {
      return;
    }
    onOpenDispenserKiosk?.();
  };

  const handleResetPaperRoll = (): void => {
    const resetResult = resetPaperRollCounter();
    setConfig((prev) => ({
      ...prev,
      paperRollUsed: resetResult.paperRollUsed,
    }));
    onConfigSaved?.(resetResult);
    setDeviceFeedback({
      ok: true,
      text: `Penghitung kertas direset ke gulungan baru (${getPaperRollRemaining({
        paperRollCapacity: parsedPaperCapacity,
        paperRollUsed: 0,
      })} dari ${parsedPaperCapacity} karcis siap cetak).`,
    });
  };

  const handleSaveGlobalFine = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!isAdmin) {
      return;
    }

    setFineFeedback(null);
    const trimmed = lostTicketFineInput.trim();
    const parsedFine = trimmed === '' ? 0 : Number.parseInt(trimmed, 10);

    if (!Number.isFinite(parsedFine) || parsedFine < 0 || parsedFine > MAX_LOST_TICKET_FINE) {
      setFineFeedback({
        ok: false,
        text: 'Denda karcis hilang harus berupa angka 0 sampai 10.000.000.',
      });
      return;
    }

    setIsSavingFine(true);
    try {
      const updated = await api.settings.update({ lost_ticket_fine: parsedFine });
      saveCachedLostTicketFine(updated.lost_ticket_fine);
      setLostTicketFineInput(String(updated.lost_ticket_fine));
      setFineFeedback({
        ok: true,
        text:
          updated.lost_ticket_fine > 0
            ? `Denda karcis hilang global disimpan: ${formatRupiah(updated.lost_ticket_fine)}.`
            : 'Denda karcis hilang global diset ke Rp 0 (tidak tercetak nominal di struk).',
      });
    } catch (err) {
      setFineFeedback({
        ok: false,
        text:
          err instanceof ApiClientError
            ? err.message
            : 'Gagal menyimpan pengaturan denda ke server. Pastikan koneksi internet aktif.',
      });
    } finally {
      setIsSavingFine(false);
    }
  };

  const updateDeviceMode = (deviceMode: DeviceOperationalMode): void => {
    setConfig((prev) => ({ ...prev, deviceMode }));
    setDeviceFeedback(null);
  };

  const updateLaneMode = (laneMode: DispenserLaneMode): void => {
    setConfig((prev) => ({ ...prev, laneMode }));
    setDeviceFeedback(null);
  };

  const parsedLostTicketFinePreview = useMemo(() => {
    const num = Number.parseInt(lostTicketFineInput.trim() || '0', 10);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }, [lostTicketFineInput]);

  return (
    <div className="space-y-6 min-w-0">
      {/* Bagian 1 & 2: Pengaturan Lokal Perangkat Ini */}
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-5 border-b border-[#E2E8F0] flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-headline text-lg font-bold text-[#0F172A]">
              Mode Dispenser &amp; Perangkat
            </h2>
            <p className="text-sm text-[#475569] mt-0.5">
              Pengaturan mode pos, jalur push-button, sisa gulungan kertas, dan audio disimpan khusus
              di perangkat ini (100% lokal, tanpa kuota database).
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#EFF6FF] border border-[#2563EB]/20 text-xs font-semibold text-[#1D4ED8] whitespace-nowrap">
            Penyimpanan Lokal Perangkat
          </span>
        </div>

        <form className="p-4 sm:p-6 space-y-6" onSubmit={handleSaveDeviceConfig}>
          {deviceFeedback && (
            <div
              role="status"
              className={`p-3.5 rounded-lg border text-sm font-medium flex items-start gap-2.5 ${
                deviceFeedback.ok
                  ? 'border-[#16A34A]/40 bg-[#DCFCE7] text-[#14532D]'
                  : 'border-[#DC2626]/40 bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              {deviceFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{deviceFeedback.text}</span>
            </div>
          )}

          {/* 1. Sakelar Mode Operasional Perangkat */}
          <div className="space-y-3">
            <span className="block text-sm font-semibold text-[#0F172A]">
              Mode Operasional Perangkat Ini
            </span>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <label
                className={`min-h-[56px] p-4 rounded-lg border flex items-start gap-3 cursor-pointer transition-colors ${
                  config.deviceMode === 'STAFF'
                    ? 'border-2 border-[#2563EB] bg-[#EFF6FF]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                }`}
              >
                <input
                  type="radio"
                  name="device-operational-mode"
                  checked={config.deviceMode === 'STAFF'}
                  onChange={() => updateDeviceMode('STAFF')}
                  className="mt-1 text-[#2563EB] focus:ring-[#2563EB]"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                    <Monitor className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>Mode Petugas (Pos Manual / Jemput Bola)</span>
                  </div>
                  <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                    Petugas menginput plat nomor &amp; memilih jenis kendaraan di workspace pos atau
                    memproses pembayaran keluar.
                  </p>
                </div>
              </label>

              <label
                className={`min-h-[56px] p-4 rounded-lg border flex items-start gap-3 cursor-pointer transition-colors ${
                  config.deviceMode === 'DISPENSER'
                    ? 'border-2 border-[#2563EB] bg-[#EFF6FF]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                }`}
              >
                <input
                  type="radio"
                  name="device-operational-mode"
                  checked={config.deviceMode === 'DISPENSER'}
                  onChange={() => updateDeviceMode('DISPENSER')}
                  className="mt-1 text-[#2563EB] focus:ring-[#2563EB]"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                    <Ticket className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>Mode Dispenser Mandiri (Push Button)</span>
                  </div>
                  <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                    Layar kiosk mandiri 1 tombol fisik/sentuh (tombol arcade USB, Enter, Spasi,
                    atau sentuh layar) di gerbang masuk.
                  </p>
                </div>
              </label>

              <label
                className={`min-h-[56px] p-4 rounded-lg border flex items-start gap-3 cursor-pointer transition-colors ${
                  config.deviceMode === 'AUTO_GATE_BRIDGE'
                    ? 'border-2 border-[#2563EB] bg-[#EFF6FF]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                }`}
              >
                <input
                  type="radio"
                  name="device-operational-mode"
                  value="AUTO_GATE_BRIDGE"
                  checked={config.deviceMode === 'AUTO_GATE_BRIDGE'}
                  onChange={() => updateDeviceMode('AUTO_GATE_BRIDGE')}
                  className="mt-1 text-[#2563EB] focus:ring-[#2563EB]"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0F172A] flex items-start gap-1.5">
                    <Zap className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                    <span>Mode Gerbang Otomatis Terpadu (1 PC Loket — Hardware Bridge)</span>
                  </div>
                  <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                    Pintu masuk berjalan otomatis di latar belakang saat tombol arcade ditekan
                    (cetak karcis + buka Portal Masuk CH1), sementara layar utama tetap fokus untuk
                    kasir pintu keluar &amp; buka Portal Keluar CH2.
                  </p>
                </div>
              </label>
            </div>

            {config.deviceMode === 'AUTO_GATE_BRIDGE' && (
              <div className="space-y-5 pt-4 border-t border-[#E2E8F0]">
                {/* Sinkronisasi URL Hardware Bridge */}
                <div className="p-4 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF]/60 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#1E3A8A]">
                        URL Hardware Bridge Aktif
                      </p>
                      <p className="font-mono-tabular text-sm font-bold text-[#0F172A] mt-0.5 break-all">
                        {activeBridgeUrl}
                      </p>
                    </div>
                    {onOpenPrinterTab && (
                      <button
                        type="button"
                        onClick={onOpenPrinterTab}
                        className="min-h-[44px] px-4 rounded-lg border border-[#2563EB]/40 bg-[#FFFFFF] hover:bg-[#EFF6FF] text-xs font-bold text-[#1D4ED8] inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4 shrink-0" />
                        <span>Atur URL &amp; Format Barcode di Tab Printer</span>
                      </button>
                    )}
                  </div>

                  <label className="min-h-[44px] px-3 py-2 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.autoUseBridgePrinter}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          autoUseBridgePrinter: e.target.checked,
                        }))
                      }
                      className="rounded text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <span className="text-xs sm:text-sm font-semibold text-[#0F172A]">
                      Otomatis gunakan printer Local Hardware Bridge saat mode ini aktif
                    </span>
                  </label>
                </div>

                {/* 3 Toggle Mode 3 */}
                <div className="grid grid-cols-1 gap-3">
                  <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0 flex items-start gap-2.5">
                      <Printer className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F172A]">
                          Otomatis Cetak Karcis &amp; Buka Portal Masuk (CH1) saat Tombol Arcade Ditekan
                        </p>
                        <p className="text-xs text-[#475569] mt-0.5">
                          Saat tombol fisik ditekan, karcis masuk dicetak via Bridge lalu relay CH1
                          terbuka otomatis (fail-safe: portal tetap tertutup bila gagal cetak).
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.autoPrintAndOpenEntry}
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          autoPrintAndOpenEntry: !prev.autoPrintAndOpenEntry,
                        }))
                      }
                      className={`min-h-[44px] min-w-[92px] px-3.5 rounded-lg border text-xs font-bold shrink-0 transition-colors ${
                        config.autoPrintAndOpenEntry
                          ? 'bg-[#2563EB] border-[#2563EB] text-white'
                          : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569]'
                      }`}
                    >
                      {config.autoPrintAndOpenEntry ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>

                  <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0 flex items-start gap-2.5">
                      <DoorOpen className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F172A]">
                          Otomatis Buka Portal Keluar (CH2) saat Pembayaran Diselesaikan
                        </p>
                        <p className="text-xs text-[#475569] mt-0.5">
                          Setelah kasir menyelesaikan pembayaran (Tunai / QRIS / VIP), relay CH2
                          langsung dipicu untuk membuka portal keluar.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.autoOpenExitGate}
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          autoOpenExitGate: !prev.autoOpenExitGate,
                        }))
                      }
                      className={`min-h-[44px] min-w-[92px] px-3.5 rounded-lg border text-xs font-bold shrink-0 transition-colors ${
                        config.autoOpenExitGate
                          ? 'bg-[#2563EB] border-[#2563EB] text-white'
                          : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569]'
                      }`}
                    >
                      {config.autoOpenExitGate ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>

                  <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0 flex items-start gap-2.5">
                      <Bell className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F172A]">
                          Notifikasi Suara &amp; Toast saat Kendaraan Masuk di Latar Belakang
                        </p>
                        <p className="text-xs text-[#475569] mt-0.5">
                          Putar bunyi konfirmasi singkat dan tampilkan toast nomor karcis di sudut
                          layar saat ada kendaraan masuk otomatis.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.backgroundEntryNotify}
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          backgroundEntryNotify: !prev.backgroundEntryNotify,
                        }))
                      }
                      className={`min-h-[44px] min-w-[92px] px-3.5 rounded-lg border text-xs font-bold shrink-0 transition-colors ${
                        config.backgroundEntryNotify
                          ? 'bg-[#2563EB] border-[#2563EB] text-white'
                          : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569]'
                      }`}
                    >
                      {config.backgroundEntryNotify ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>
                </div>

                {/* Input Jeda Anti-Spam (Cooldown) Pemicu Tombol Masuk */}
                <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-2 max-w-lg">
                  <label
                    htmlFor="auto-gate-cooldown-input"
                    className="block text-sm font-semibold text-[#0F172A]"
                  >
                    Jeda Anti-Spam (Cooldown) Pemicu Tombol Masuk
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      id="auto-gate-cooldown-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      value={autoGateCooldownInput}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                        setAutoGateCooldownInput(digits);
                      }}
                      onBlur={() => {
                        const clamped = clampAutoGateCooldownSeconds(
                          Number.parseInt(autoGateCooldownInput, 10)
                        );
                        setAutoGateCooldownInput(String(clamped));
                        setConfig((prev) => ({ ...prev, autoGateCooldownSeconds: clamped }));
                      }}
                      className="w-24 min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] font-mono-tabular text-base font-bold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                    />
                    <span className="text-xs font-medium text-[#475569]">
                      detik (1–15 dtk, default 3 dtk, aktif:{' '}
                      <strong className="font-mono-tabular text-[#0F172A]">
                        {parsedAutoGateCooldown}s
                      </strong>
                      )
                    </span>
                  </div>
                  <p className="text-xs text-[#475569]">
                    Mencegah karcis tercetak ganda dan portal CH1 terbuka berulang saat tombol
                    arcade ditekan berkali-kali.
                  </p>
                </div>

                {/* Panel Diagnostik Cepat Hardware Bridge */}
                <div className="p-4 sm:p-5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F172A]">
                        Panel Diagnostik Cepat Hardware Bridge
                      </h3>
                      <p className="text-xs text-[#475569] mt-0.5">
                        Pantau koneksi live &amp; uji relay Portal Masuk (CH1), Portal Keluar
                        (CH2), dan printer thermal langsung dari perangkat ini.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRefreshBridgeStatus()}
                      disabled={isRefreshingBridge}
                      className="min-h-[40px] px-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#EFF6FF] text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-[#2563EB] ${
                          isRefreshingBridge ? 'animate-spin' : ''
                        }`}
                      />
                      <span>{isRefreshingBridge ? 'Memuat...' : 'Refresh Status'}</span>
                    </button>
                  </div>

                  {/* Ringkasan Live Bridge */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] min-w-0">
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
                        <span>WebSocket Bridge</span>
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
                        {bridgeWsState === 'connected'
                          ? 'Terhubung'
                          : bridgeWsState === 'connecting'
                            ? 'Menghubungkan...'
                            : 'Terputus'}
                      </p>
                    </div>

                    <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] min-w-0">
                      <p className="text-[11px] font-semibold text-[#475569] flex items-center gap-1">
                        <Cpu
                          className={`w-3.5 h-3.5 shrink-0 ${
                            bridgeStatus?.arduino?.connected ? 'text-[#16A34A]' : 'text-[#D97706]'
                          }`}
                        />
                        <span>Arduino COM Port</span>
                      </p>
                      <p
                        className={`text-xs font-bold mt-1 truncate ${
                          bridgeStatus?.arduino?.connected ? 'text-[#15803D]' : 'text-[#B45309]'
                        }`}
                      >
                        {bridgeStatus?.arduino?.activePort
                          ? `Terhubung (${bridgeStatus.arduino.activePort})`
                          : bridgeStatus?.arduino?.connected
                            ? 'Terhubung'
                            : 'Terputus'}
                      </p>
                    </div>

                    <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] min-w-0">
                      <p className="text-[11px] font-semibold text-[#475569] flex items-center gap-1">
                        <Printer className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                        <span>Printer Aktif</span>
                      </p>
                      <p className="text-xs font-bold text-[#0F172A] mt-1 break-words">
                        {formatBridgePrinterLabel(bridgeStatus)}
                      </p>
                    </div>
                  </div>

                  {diagnosticFeedback && (
                    <div
                      role="status"
                      className={`p-3 rounded-lg border text-xs font-semibold flex items-start gap-2 ${
                        diagnosticFeedback.ok
                          ? 'border-[#16A34A]/40 bg-[#DCFCE7] text-[#14532D]'
                          : 'border-[#DC2626]/40 bg-[#FEF2F2] text-[#991B1B]'
                      }`}
                    >
                      {diagnosticFeedback.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span className="break-words min-w-0">{diagnosticFeedback.text}</span>
                    </div>
                  )}

                  {/* 3 Tombol Uji Langsung */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleDiagnosticAction('ch1')}
                      disabled={diagnosticBusy !== null}
                      className="min-h-[44px] px-4 rounded-lg border border-[#2563EB]/40 bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      <DoorOpen className="w-4 h-4 shrink-0" />
                      <span>
                        {diagnosticBusy === 'ch1' ? 'Membuka CH1...' : 'Tes Buka Portal Masuk (CH1)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDiagnosticAction('ch2')}
                      disabled={diagnosticBusy !== null}
                      className="min-h-[44px] px-4 rounded-lg border border-[#16A34A]/40 bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#15803D] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      <DoorOpen className="w-4 h-4 shrink-0" />
                      <span>
                        {diagnosticBusy === 'ch2'
                          ? 'Membuka CH2...'
                          : 'Tes Buka Portal Keluar (CH2)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDiagnosticAction('print')}
                      disabled={diagnosticBusy !== null}
                      className="min-h-[44px] px-4 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      <Printer className="w-4 h-4 shrink-0" />
                      <span>
                        {diagnosticBusy === 'print' ? 'Mencetak...' : 'Tes Cetak Karcis'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {config.deviceMode === 'DISPENSER' && (
              <div className="p-4 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#0F172A]">
                    Kiosk Dispenser Siap Diaktifkan
                  </p>
                  <p className="text-xs text-[#1E3A8A] mt-0.5">
                    Buka tampilan layar penuh kiosk. Tekan <code className="font-mono-tabular font-bold">Ctrl+Shift+S</code> atau ketuk pojok kanan atas 3x untuk kembali ke Pengaturan.
                  </p>
                </div>
                {onOpenDispenserKiosk && (
                  <button
                    type="button"
                    onClick={handleLaunchDispenserKiosk}
                    className="min-h-[44px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
                  >
                    <Maximize2 className="w-4 h-4" />
                    <span>Buka Layar Kiosk Dispenser Sekarang</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 2. Konfigurasi Dispenser (tampil saat Mode Dispenser) */}
          {config.deviceMode === 'DISPENSER' && (
            <div className="space-y-6 pt-4 border-t border-[#E2E8F0]">
              {/* Tipe Jalur Dispenser (Opsi A vs Opsi B) */}
              <div className="space-y-3">
                <span className="block text-sm font-semibold text-[#0F172A]">
                  Tipe Jalur Dispenser
                </span>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <label
                    className={`min-h-[48px] p-4 rounded-lg border flex items-start gap-3 cursor-pointer transition-colors ${
                      config.laneMode === 'OPTION_A_GENERAL'
                        ? 'border-2 border-[#2563EB] bg-[#EFF6FF]'
                        : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="dispenser-lane-mode"
                      checked={config.laneMode === 'OPTION_A_GENERAL'}
                      onChange={() => updateLaneMode('OPTION_A_GENERAL')}
                      className="mt-1 text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#0F172A]">
                        Opsi A — 1 Tombol Umum
                      </div>
                      <p className="text-xs text-[#475569] mt-1">
                        Cocok untuk pintu masuk gabungan. Jenis kendaraan &amp; tarif ditentukan
                        petugas di Pintu Keluar.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`min-h-[48px] p-4 rounded-lg border flex items-start gap-3 cursor-pointer transition-colors ${
                      config.laneMode === 'OPTION_B_LOCKED'
                        ? 'border-2 border-[#2563EB] bg-[#EFF6FF]'
                        : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="dispenser-lane-mode"
                      checked={config.laneMode === 'OPTION_B_LOCKED'}
                      onChange={() => updateLaneMode('OPTION_B_LOCKED')}
                      className="mt-1 text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#0F172A]">
                        Opsi B — Jalur Terpisah Terkunci
                      </div>
                      <p className="text-xs text-[#475569] mt-1">
                        Khusus 1 kategori kendaraan (misal Jalur Motor atau Jalur Mobil). Tarif
                        langsung tercetak di karcis.
                      </p>
                    </div>
                  </label>
                </div>

                {config.laneMode === 'OPTION_B_LOCKED' && (
                  <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
                    <label
                      htmlFor="dispenser-locked-vehicle"
                      className="block text-sm font-semibold text-[#0F172A]"
                    >
                      Kategori Kendaraan Terkunci
                    </label>
                    <select
                      id="dispenser-locked-vehicle"
                      value={config.lockedVehicleTypeId ?? ''}
                      onChange={(e) => {
                        const rawId = e.target.value;
                        const parsed = rawId ? Number.parseInt(rawId, 10) : null;
                        setConfig((prev) => ({
                          ...prev,
                          lockedVehicleTypeId:
                            parsed !== null && Number.isInteger(parsed) && parsed > 0
                              ? parsed
                              : null,
                        }));
                      }}
                      className="w-full sm:max-w-md min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                    >
                      <option value="">
                        {isLoadingVehicles
                          ? 'Memuat kategori kendaraan...'
                          : '-- Pilih Jenis Kendaraan --'}
                      </option>
                      {vehicles.map((vehicle) => (
                        <option key={vehicle.id} value={vehicle.id}>
                          {vehicle.name} — {formatRupiah(vehicle.flat_rate)}
                        </option>
                      ))}
                    </select>
                    {!isLoadingVehicles && vehicles.length === 0 && (
                      <p className="text-xs font-medium text-[#D97706]">
                        Belum ada tarif kendaraan aktif. Tambahkan terlebih dahulu di tab Master Tarif Kendaraan.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Cooldown, Audio Feedback & Dark Idle Mode */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Cooldown Anti-Spam */}
                <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
                  <label
                    htmlFor="dispenser-cooldown-input"
                    className="block text-sm font-semibold text-[#0F172A]"
                  >
                    Jeda Anti-Spam (Detik)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="dispenser-cooldown-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      value={cooldownInput}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                        setCooldownInput(digits);
                      }}
                      onBlur={() => {
                        const clamped = clampCooldownSeconds(
                          Number.parseInt(cooldownInput, 10)
                        );
                        setCooldownInput(String(clamped));
                        setConfig((prev) => ({ ...prev, cooldownSeconds: clamped }));
                      }}
                      className="w-24 min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] font-mono-tabular text-base font-bold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                    />
                    <span className="text-xs font-medium text-[#475569]">
                      detik (2–10 dtk, aktif: <strong className="font-mono-tabular text-[#0F172A]">{parsedCooldown}s</strong>)
                    </span>
                  </div>
                  <p className="text-xs text-[#475569]">
                    Mencegah karcis tercetak ganda jika tombol ditekan berulang kali.
                  </p>
                </div>

                {/* Suara Panduan (Audio Feedback) */}
                <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {config.audioEnabled ? (
                        <Volume2 className="w-4 h-4 text-[#2563EB]" />
                      ) : (
                        <VolumeX className="w-4 h-4 text-[#475569]" />
                      )}
                      <span className="text-sm font-semibold text-[#0F172A]">
                        Suara Panduan
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.audioEnabled}
                      onClick={() =>
                        setConfig((prev) => ({ ...prev, audioEnabled: !prev.audioEnabled }))
                      }
                      className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-bold transition-colors ${
                        config.audioEnabled
                          ? 'bg-[#2563EB] border-[#2563EB] text-white'
                          : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569]'
                      }`}
                    >
                      {config.audioEnabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>
                  <p className="text-xs text-[#475569]">
                    Bunyi bip konfirmasi &amp; suara &ldquo;Karcis sedang dicetak, silakan
                    diambil&rdquo;.
                  </p>
                  <button
                    type="button"
                    onClick={() => testDispenserVoiceFeedback()}
                    className="w-full min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#EFF6FF] text-xs font-semibold text-[#0F172A] inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Volume2 className="w-4 h-4 text-[#2563EB]" />
                    <span>Tes Suara</span>
                  </button>
                </div>

                {/* Mode Layar Gelap (Dark Idle Mode) */}
                <div className="p-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Moon className="w-4 h-4 text-[#0F172A]" />
                      <span className="text-sm font-semibold text-[#0F172A]">
                        Mode Layar Gelap
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.darkIdleMode}
                      onClick={() =>
                        setConfig((prev) => ({ ...prev, darkIdleMode: !prev.darkIdleMode }))
                      }
                      className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-bold transition-colors ${
                        config.darkIdleMode
                          ? 'bg-[#0F172A] border-[#0F172A] text-white'
                          : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569]'
                      }`}
                    >
                      {config.darkIdleMode ? 'Aktif' : 'Terang'}
                    </button>
                  </div>
                  <p className="text-xs text-[#475569]">
                    Latar OLED gelap saat siaga untuk menghemat daya &amp; mengurangi panas di
                    dalam boks dispenser.
                  </p>
                </div>
              </div>

              {/* Penghitung Sisa Kertas (Paper Roll Counter) */}
              <div className="p-4 sm:p-5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Penghitung Sisa Kertas (Paper Roll Counter)
                    </h3>
                    <p className="text-xs text-[#475569] mt-0.5">
                      Melacak estimasi sisa karcis secara lokal per perangkat tanpa menyentuh server.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetPaperRoll}
                    className="min-h-[44px] px-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#EFF6FF] text-xs font-bold text-[#0F172A] inline-flex items-center gap-2 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4 text-[#2563EB]" />
                    <span>Reset Gulungan Baru</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-4 space-y-1.5">
                    <label
                      htmlFor="paper-roll-capacity"
                      className="block text-xs font-semibold text-[#0F172A]"
                    >
                      Kapasitas 1 Gulungan (Karcis)
                    </label>
                    <input
                      id="paper-roll-capacity"
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={paperCapacityInput}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                        setPaperCapacityInput(digits);
                      }}
                      onBlur={() => {
                        const clamped = clampPaperRollCapacity(
                          Number.parseInt(paperCapacityInput, 10)
                        );
                        setPaperCapacityInput(String(clamped));
                        setConfig((prev) => ({ ...prev, paperRollCapacity: clamped }));
                      }}
                      className="w-full sm:w-40 min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] font-mono-tabular text-sm font-bold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                    />
                    <p className="text-[11px] text-[#475569]">
                      Default 600 karcis (roll thermal 80x80mm, rentang 10–5000).
                    </p>
                  </div>

                  <div className="sm:col-span-8 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-mono-tabular text-sm font-bold text-[#0F172A]">
                        Tersisa {paperRemaining} dari {parsedPaperCapacity} karcis
                      </span>
                      <span
                        className={`font-mono-tabular text-xs font-bold ${
                          paperLow
                            ? 'text-[#DC2626]'
                            : paperPercentage < 20
                              ? 'text-[#D97706]'
                              : 'text-[#16A34A]'
                        }`}
                      >
                        {paperPercentage}% (Terpakai: {config.paperRollUsed})
                      </span>
                    </div>
                    <div className="w-full h-3 rounded-full bg-[#E2E8F0] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${paperBarColorClass}`}
                        style={{ width: `${paperPercentage}%` }}
                      />
                    </div>
                    {paperLow && (
                      <p className="text-xs font-semibold text-[#DC2626] flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Sisa kertas di bawah 10%! Segera ganti gulungan baru lalu klik Reset
                          Gulungan Baru.
                        </span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Panel Uji Tombol Fisik (Tanpa Cetak Kertas) */}
              <div
                tabIndex={0}
                className="p-4 sm:p-5 rounded-lg border-2 border-dashed border-[#CBD5E1] bg-[#FFFFFF] space-y-4 focus:outline-none focus:border-[#2563EB]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                      <Gamepad2 className="w-4 h-4 text-[#2563EB]" />
                      <span>Panel Uji Tombol Fisik (Tanpa Cetak Kertas)</span>
                    </h3>
                    <p className="text-xs text-[#475569] mt-0.5">
                      Tekan tombol <strong className="text-[#0F172A]">Enter</strong>,{' '}
                      <strong className="text-[#0F172A]">Spasi</strong>, atau{' '}
                      <strong className="text-[#0F172A]">Tombol Arcade USB</strong> untuk menguji
                      respons kabel/sakelar &amp; audio tanpa membuang kertas.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-button-tester="true"
                    onClick={() => setIsTesterArmed((prev) => !prev)}
                    className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-bold transition-colors ${
                      isTesterArmed
                        ? 'bg-[#DCFCE7] border-[#16A34A]/40 text-[#14532D]'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    {isTesterArmed ? 'Uji Tombol Aktif' : 'Uji Tombol Dijeda'}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6 p-4 rounded-lg bg-[#0F172A] text-white">
                  {/* Lampu Virtual Besar */}
                  <div className="flex flex-col items-center gap-2 shrink-0">
                    <div
                      aria-live="polite"
                      className={`w-20 h-20 rounded-full border-4 flex items-center justify-center transition-all duration-75 ${
                        isLampLit
                          ? 'bg-[#22C55E] border-[#86EFAC] shadow-[0_0_28px_rgba(34,197,94,0.85)] scale-105'
                          : 'bg-[#1E293B] border-[#334155]'
                      }`}
                    >
                      <span
                        className={`font-mono-tabular text-xs font-extrabold uppercase tracking-wider ${
                          isLampLit ? 'text-[#052E16]' : 'text-[#94A3B8]'
                        }`}
                      >
                        {isLampLit ? 'TEKAN' : 'SIAGA'}
                      </span>
                    </div>
                  </div>

                  {/* Detail Sumber Input & Counter */}
                  <div className="flex-1 min-w-0 w-full space-y-2 text-center sm:text-left">
                    <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2">
                      <span className="text-xs uppercase tracking-wider text-[#94A3B8] font-semibold">
                        Input Terakhir Terdeteksi
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#1E293B] border border-[#334155] font-mono-tabular text-xs font-bold text-[#E2E8F0]">
                        Jumlah Tekan Uji: {testPressCount}
                      </span>
                    </div>

                    <p className="font-mono-tabular text-base sm:text-lg font-bold text-[#F8FAFC] break-words">
                      {lastInputLabel}
                    </p>

                    <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-[#CBD5E1]">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1E293B]">
                        <Keyboard className="w-3.5 h-3.5 text-[#60A5FA]" />
                        <span>Enter / Spasi</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1E293B]">
                        <Gamepad2 className="w-3.5 h-3.5 text-[#34D399]" />
                        <span>
                          {connectedGamepadNames.length > 0
                            ? `Terhubung: ${connectedGamepadNames.join(', ')}`
                            : 'Belum ada USB Gamepad terdeteksi — tekan tombol arcade atau gunakan Enter/Spasi'}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tombol Simpan Pengaturan Perangkat */}
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>Simpan Konfigurasi Perangkat</span>
            </button>
          </div>
        </form>
      </section>

      {/* Bagian 3: Pengaturan Global Denda Karcis Hilang (D1 app_settings) */}
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-5 border-b border-[#E2E8F0] flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-headline text-lg font-bold text-[#0F172A]">
              Pengaturan Global Denda Karcis Hilang
            </h2>
            <p className="text-sm text-[#475569] mt-0.5">
              Nominal denda ini disimpan terpusat di database (Cloudflare D1) dan otomatis dicetak
              pada bagian peringatan karcis dispenser.
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-semibold text-[#475569] whitespace-nowrap">
            Sinkron Global (D1)
          </span>
        </div>

        <form className="p-4 sm:p-6 space-y-4" onSubmit={(e) => void handleSaveGlobalFine(e)}>
          {fineFeedback && (
            <div
              role="status"
              className={`p-3.5 rounded-lg border text-sm font-medium flex items-start gap-2.5 ${
                fineFeedback.ok
                  ? 'border-[#16A34A]/40 bg-[#DCFCE7] text-[#14532D]'
                  : 'border-[#DC2626]/40 bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              {fineFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{fineFeedback.text}</span>
            </div>
          )}

          {!isAdmin && (
            <div className="p-3.5 rounded-lg border border-[#D97706]/40 bg-[#FEF3C7] text-xs text-[#78350F] flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
              <span>
                Mode baca saja: hanya pengguna dengan peran <strong>ADMIN</strong> yang dapat
                mengubah denda karcis hilang global.
              </span>
            </div>
          )}

          <div className="space-y-2 max-w-md">
            <label
              htmlFor="lost-ticket-fine-input"
              className="block text-sm font-semibold text-[#0F172A]"
            >
              Nominal Denda Karcis Hilang (Rp)
            </label>
            <div className="flex items-center gap-2">
              <span className="min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] font-mono-tabular text-sm font-bold text-[#475569] inline-flex items-center">
                Rp
              </span>
              <input
                id="lost-ticket-fine-input"
                type="text"
                inputMode="numeric"
                disabled={!isAdmin || isLoadingSettings || isSavingFine}
                value={lostTicketFineInput}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
                  setLostTicketFineInput(digits);
                }}
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] font-mono-tabular text-base font-bold text-[#0F172A] focus:outline-none focus:border-[#2563EB] disabled:bg-[#F8FAFC] disabled:text-[#64748B]"
              />
            </div>
            <p className="text-xs text-[#475569]">
              {isLoadingSettings
                ? 'Memuat pengaturan denda dari server...'
                : parsedLostTicketFinePreview > 0
                  ? `Pratinjau tercetak di struk: "Denda Karcis Hilang: ${formatRupiah(parsedLostTicketFinePreview)}"`
                  : 'Nilai 0 berarti tanpa nominal denda tercetak (hanya menampilkan pesan peringatan simpan karcis).'}
            </p>
          </div>

          {isAdmin && (
            <div className="pt-1">
              <button
                type="submit"
                disabled={isLoadingSettings || isSavingFine}
                className="min-h-[44px] px-5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>{isSavingFine ? 'Menyimpan...' : 'Simpan Denda Global'}</span>
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
};
