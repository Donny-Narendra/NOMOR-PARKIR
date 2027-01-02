import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  DoorOpen,
  Printer,
  QrCode,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Ticket,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { CancelTicketModal } from '../components/CancelTicketModal';
import { EmergencyGateModal } from '../components/EmergencyGateModal';
import {
  LostTicketModal,
  type LostTicketSubmitPayload,
} from '../components/LostTicketModal';
import {
  CashTenderCalculator,
  OfflineClaimModal,
  QrisContrastCard,
  VIP_REASONS,
  type OfflineClaimSubmitPayload,
} from '../components/OfflineClaimModal';
import { QrScannerModal } from '../components/QrScannerModal';
import { offlineDb } from '../db/offlineDb';
import { api, ApiClientError } from '../lib/api';
import {
  openExitGate,
  PARKED_LIST_CHANGED_EVENT,
  shouldAutoConnectBridge,
  subscribeBridgeStatus,
  type BridgeConnectionState,
} from '../services/hardwareBridgeClient';
import { loadPrinterConfig, printParkingTicket } from '../lib/printer';
import { getCachedActiveVehicles, refreshVehiclesCacheFromApi } from '../lib/vehicleCache';
import {
  formatLocalDateKey,
  getNextDailyTicketNumber,
  getOrCreateDevicePrefix,
  syncLocalDailySequence,
} from '../utils/devicePrefix';
import {
  DISPENSER_CONFIG_CHANGED_EVENT,
  loadCachedLostTicketFine,
  loadDispenserConfig,
  saveCachedLostTicketFine,
} from '../utils/dispenserConfig';
import type { EscPosTicketPayload } from '../utils/escposBuilder';
import {
  formatEntryDateTimeFull,
  formatEntryDateTimeShort,
  formatParkedDuration,
  isOvernightParked,
} from '../utils/parkingDuration';
import { printViaRawBT } from '../utils/rawbtPrinter';
import type {
  CancelReasonCategory,
  DispenserDeviceConfig,
  GateChannel,
  HardwareBridgeStatus,
  ParkingTransaction,
  PaymentMethod,
  ShiftRecord,
  UserRole,
  VehicleType,
} from '../types/domain';

export interface AutoGateLastEntry {
  ticketNumber: string;
  entryTime: string;
  gateOpened: boolean;
  warning: string | null;
}

interface PosWorkspacePageProps {
  userRole: UserRole;
  activeShift: ShiftRecord | null;
  isOnline: boolean;
  lastSyncAt: number;
  initialParkedFilter?: 'all' | 'overnight';
  lastAutoGateEntry?: AutoGateLastEntry | null;
  lastAutoGateError?: string | null;
  onParkedFilterChange?: (filter: 'all' | 'overnight') => void;
  onQueueChanged: () => Promise<void>;
  onActiveShiftChange: (shift: ShiftRecord | null) => void;
  onGoToShifts: () => void;
}

const SIX_DIGIT_TICKET_REGEX = /^[1-9][1-9]\d{4}$/;

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

function formatTicketDateTimeWib(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const datePart = date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: '2-digit',
  });
  const timePart = date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} ${timePart} WIB`;
}

function formatReprintTime(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${day}/${month} ${hours}:${minutes}`;
}

export const PosWorkspacePage: React.FC<PosWorkspacePageProps> = ({
  userRole,
  activeShift,
  isOnline,
  lastSyncAt,
  initialParkedFilter = 'all',
  lastAutoGateEntry = null,
  lastAutoGateError = null,
  onParkedFilterChange,
  onQueueChanged,
  onActiveShiftChange,
  onGoToShifts,
}) => {
  const canBulkCancelDispenser = userRole === 'PENGAWAS' || userRole === 'ADMIN';
  const [dispenserConfig, setDispenserConfig] = useState<DispenserDeviceConfig>(() =>
    loadDispenserConfig()
  );
  const isAutoGateMode = dispenserConfig.deviceMode === 'AUTO_GATE_BRIDGE';
  const isAutoOpenExitGate = isAutoGateMode && dispenserConfig.autoOpenExitGate;
  const [bridgeWsState, setBridgeWsState] = useState<BridgeConnectionState>('disconnected');
  const [bridgeStatus, setBridgeStatus] = useState<HardwareBridgeStatus | null>(null);
  const [emergencyGateChannel, setEmergencyGateChannel] = useState<GateChannel | null>(null);
  const [showManualEntryInAutoGate, setShowManualEntryInAutoGate] = useState<boolean>(false);
  const [showManualOverrideShortcut, setShowManualOverrideShortcut] = useState<boolean>(false);

  const plateInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const entrySectionRef = useRef<HTMLElement | null>(null);
  const exitSectionRef = useRef<HTMLElement | null>(null);
  const paymentPanelFocusRef = useRef<HTMLDivElement | null>(null);
  const completePaymentActionRef = useRef<(() => void) | null>(null);
  const prevInitialParkedFilterRef = useRef<'all' | 'overnight'>(initialParkedFilter);
  const prevLastSyncAtRef = useRef<number>(lastSyncAt);
  const reprintTimersRef = useRef<Map<string, number>>(new Map());
  const isAutoGateModeRef = useRef<boolean>(isAutoGateMode);
  isAutoGateModeRef.current = isAutoGateMode;

  const focusExitSearchInput = useCallback((): void => {
    if (!isAutoGateModeRef.current) {
      return;
    }
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  }, []);

  // Master vehicles & active parked transactions
  const [vehicles, setVehicles] = useState<VehicleType[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [plateNumber, setPlateNumber] = useState<string>('');
  const [isSubmittingEntry, setIsSubmittingEntry] = useState<boolean>(false);

  const [parkedList, setParkedList] = useState<ParkingTransaction[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isLoadingParked, setIsLoadingParked] = useState<boolean>(true);

  // Selected vehicle for exit & payment
  const [selectedExitTx, setSelectedExitTx] = useState<ParkingTransaction | null>(null);
  const [exitVehicleTypeId, setExitVehicleTypeId] = useState<number | null>(null);
  const [isEditingExitVehicle, setIsEditingExitVehicle] = useState<boolean>(false);
  const [downgradeReason, setDowngradeReason] = useState<string>('');
  const [cashReceived, setCashReceived] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [vipReason, setVipReason] = useState<string>('');
  const [isSubmittingExit, setIsSubmittingExit] = useState<boolean>(false);

  const [mobileTab, setMobileTab] = useState<'entry' | 'exit'>(() =>
    initialParkedFilter === 'overnight' || loadDispenserConfig().deviceMode === 'AUTO_GATE_BRIDGE'
      ? 'exit'
      : 'entry'
  );
  const [parkedFilter, setParkedFilter] = useState<'all' | 'overnight' | 'dispenser'>(
    initialParkedFilter
  );
  const [selectedDispenserIds, setSelectedDispenserIds] = useState<string[]>([]);
  const [isBulkCancelModalOpen, setIsBulkCancelModalOpen] = useState<boolean>(false);
  const [bulkCancelReason, setBulkCancelReason] = useState<string>('Pencetan iseng dispenser');
  const [bulkCancelError, setBulkCancelError] = useState<string | null>(null);
  const [isSubmittingBulkCancel, setIsSubmittingBulkCancel] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isMobilePaymentOpen, setIsMobilePaymentOpen] = useState<boolean>(false);

  const [lastCompletedExit, setLastCompletedExit] = useState<EscPosTicketPayload | null>(null);
  const [isPrintingExit, setIsPrintingExit] = useState<boolean>(false);
  const [cancellingTx, setCancellingTx] = useState<ParkingTransaction | null>(null);
  const [isSubmittingCancel, setIsSubmittingCancel] = useState<boolean>(false);
  const [isQrScannerOpen, setIsQrScannerOpen] = useState<boolean>(false);
  const [isLostTicketOpen, setIsLostTicketOpen] = useState<boolean>(false);
  const [isSubmittingLostTicket, setIsSubmittingLostTicket] = useState<boolean>(false);
  const [offlineClaimTicket, setOfflineClaimTicket] = useState<string | null>(null);
  const [isSubmittingOfflineClaim, setIsSubmittingOfflineClaim] = useState<boolean>(false);
  const [offlineClaimError, setOfflineClaimError] = useState<string | null>(null);
  const [lostTicketFine, setLostTicketFine] = useState<number>(() => loadCachedLostTicketFine());
  const [reprintCooldownMap, setReprintCooldownMap] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const dispatchTicketPrint = async (
    ticket: EscPosTicketPayload
  ): Promise<{ ok: boolean; message: string }> => {
    const printerConfig = loadPrinterConfig();
    if (printerConfig.mode === 'RAWBT') {
      const res = printViaRawBT(ticket, printerConfig);
      return { ok: res.ok, message: res.message };
    }
    return printParkingTicket(ticket, printerConfig);
  };

  const loadFromOfflineCache = useCallback(async (): Promise<void> => {
    const cachedVehicles = await getCachedActiveVehicles();
    setVehicles(cachedVehicles);
    setSelectedVehicleId((prev) => {
      if (prev && cachedVehicles.some((v) => v.id === prev)) return prev;
      return cachedVehicles[1]?.id ?? cachedVehicles[0]?.id ?? null;
    });

    const parked = await offlineDb.local_parked.orderBy('entry_time').reverse().toArray();
    setParkedList(parked);
    setSelectedExitTx((prev) => {
      if (prev && parked.some((tx) => tx.id === prev.id)) return prev;
      return isAutoGateModeRef.current ? null : (parked[0] ?? null);
    });
  }, []);

  const loadInitialData = useCallback(async () => {
    setIsLoadingParked(true);
    try {
      let activeVehicles = await getCachedActiveVehicles();

      if (!navigator.onLine) {
        await loadFromOfflineCache();
        return;
      }

      if (activeVehicles.length === 0) {
        const fetchedVehicles = await refreshVehiclesCacheFromApi();
        activeVehicles = fetchedVehicles
          .filter((v) => v.is_active === 1)
          .sort((a, b) => a.shortcut_key.localeCompare(b.shortcut_key));
      }

      const activeRes = await api.parking.active();
      await offlineDb.transaction('rw', offlineDb.local_parked, async () => {
        await offlineDb.local_parked.clear();
        if (activeRes.transactions.length > 0) {
          await offlineDb.local_parked.bulkPut(activeRes.transactions);
        }
      });

      setVehicles(activeVehicles);
      setSelectedVehicleId((prev) => {
        if (prev && activeVehicles.some((v) => v.id === prev)) return prev;
        return activeVehicles[1]?.id ?? activeVehicles[0]?.id ?? null;
      });
      setParkedList(activeRes.transactions);
      setSelectedExitTx((prev) => {
        if (prev && activeRes.transactions.some((tx) => tx.id === prev.id)) return prev;
        return isAutoGateModeRef.current ? null : (activeRes.transactions[0] ?? null);
      });
    } catch (err) {
      if (!(err instanceof ApiClientError)) {
        await loadFromOfflineCache();
      } else {
        setFeedback({
          ok: false,
          text: err.message,
        });
      }
    } finally {
      setIsLoadingParked(false);
    }
  }, [loadFromOfflineCache]);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  // Sinkronkan konfigurasi perangkat secara real-time (Mode 1 vs Mode 3 AUTO_GATE_BRIDGE)
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleDispenserConfigChanged = (event: Event): void => {
      const custom = event as CustomEvent<DispenserDeviceConfig>;
      const nextCfg =
        custom.detail && typeof custom.detail === 'object'
          ? custom.detail
          : loadDispenserConfig();
      setDispenserConfig(nextCfg);
    };
    window.addEventListener(DISPENSER_CONFIG_CHANGED_EVENT, handleDispenserConfigChanged);
    return () => {
      window.removeEventListener(DISPENSER_CONFIG_CHANGED_EVENT, handleDispenserConfigChanged);
    };
  }, []);

  // Berlangganan status WebSocket Hardware Bridge hanya saat Mode 3 (zero D1 polling)
  useEffect(() => {
    if (!isAutoGateMode) {
      return;
    }
    setMobileTab('exit');
    focusExitSearchInput();
    return subscribeBridgeStatus((nextState, nextStatus) => {
      setBridgeWsState(nextState);
      setBridgeStatus(nextStatus);
    });
  }, [isAutoGateMode, focusExitSearchInput]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleParkedChanged = (event: Event): void => {
      if (
        event instanceof CustomEvent &&
        event.detail &&
        typeof event.detail === 'object' &&
        'transaction' in event.detail
      ) {
        const detail = event.detail as { transaction?: ParkingTransaction };
        const newTx = detail.transaction;
        if (newTx && typeof newTx.id === 'string') {
          setParkedList((prev) => {
            if (prev.some((item) => item.id === newTx.id)) {
              return prev;
            }
            return [newTx, ...prev];
          });
          return;
        }
      }
      void loadFromOfflineCache();
    };
    window.addEventListener(PARKED_LIST_CHANGED_EVENT, handleParkedChanged);
    return () => {
      window.removeEventListener(PARKED_LIST_CHANGED_EVENT, handleParkedChanged);
    };
  }, [loadFromOfflineCache]);

  // Muat tarif denda karcis hilang 1x saat mount (zero API polling)
  useEffect(() => {
    let isMounted = true;
    const loadFineOnce = async (): Promise<void> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }
      try {
        const settings = await api.settings.get();
        saveCachedLostTicketFine(settings.lost_ticket_fine);
        if (isMounted) {
          setLostTicketFine(settings.lost_ticket_fine);
        }
      } catch {
        // Pertahankan nilai cache lokal bila gagal memuat pengaturan denda
      }
    };
    void loadFineOnce();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const timersMap = reprintTimersRef.current;
    return () => {
      timersMap.forEach((timerId) => {
        window.clearTimeout(timerId);
      });
      timersMap.clear();
    };
  }, []);

  useEffect(() => {
    if (prevInitialParkedFilterRef.current !== initialParkedFilter) {
      prevInitialParkedFilterRef.current = initialParkedFilter;
      setParkedFilter(initialParkedFilter);
      setSelectedDispenserIds([]);
      if (initialParkedFilter === 'overnight') {
        setMobileTab('exit');
      }
    }
  }, [initialParkedFilter]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (lastSyncAt > prevLastSyncAtRef.current && isOnline) {
      prevLastSyncAtRef.current = lastSyncAt;
      void loadInitialData();
    } else if (lastSyncAt !== prevLastSyncAtRef.current) {
      prevLastSyncAtRef.current = lastSyncAt;
    }
  }, [lastSyncAt, isOnline, loadInitialData]);

  const selectedExitTxId = selectedExitTx?.id ?? null;
  const selectedExitTxInitialVehicleTypeId = selectedExitTx?.vehicle_type_id ?? null;

  useEffect(() => {
    setExitVehicleTypeId(selectedExitTxInitialVehicleTypeId);
    setIsEditingExitVehicle(false);
    setDowngradeReason('');
    setCashReceived('');
  }, [selectedExitTxId, selectedExitTxInitialVehicleTypeId]);

  const overnightCount = useMemo(() => {
    return parkedList.filter((tx) => isOvernightParked(tx.entry_time, nowMs)).length;
  }, [parkedList, nowMs]);

  const dispenserCount = useMemo(() => {
    return parkedList.filter((tx) => tx.entry_source === 'DISPENSER').length;
  }, [parkedList]);

  const latestDispenserPrintToday = useMemo(() => {
    const todayKey = formatLocalDateKey(new Date(nowMs));
    let latestMs = -1;
    let latestDate: Date | null = null;
    for (const tx of parkedList) {
      if (tx.entry_source !== 'DISPENSER') {
        continue;
      }
      const parsed = new Date(tx.entry_time);
      const ms = parsed.getTime();
      if (Number.isNaN(ms) || formatLocalDateKey(parsed) !== todayKey) {
        continue;
      }
      if (ms > latestMs) {
        latestMs = ms;
        latestDate = parsed;
      }
    }
    if (!latestDate) {
      return null;
    }
    const hh = String(latestDate.getHours()).padStart(2, '0');
    const mm = String(latestDate.getMinutes()).padStart(2, '0');
    return `${hh}.${mm} WIB`;
  }, [parkedList, nowMs]);

  const filteredParkedList = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    const filtered = parkedList.filter((tx) => {
      if (parkedFilter === 'overnight' && !isOvernightParked(tx.entry_time, nowMs)) {
        return false;
      }
      if (parkedFilter === 'dispenser' && tx.entry_source !== 'DISPENSER') {
        return false;
      }
      if (!q) return true;
      return (
        tx.ticket_number.toUpperCase().includes(q) ||
        (tx.plate_number ?? '').toUpperCase().includes(q)
      );
    });

    if (parkedFilter === 'overnight') {
      return [...filtered].sort(
        (a, b) => new Date(a.entry_time).getTime() - new Date(b.entry_time).getTime()
      );
    }
    return filtered;
  }, [parkedList, searchQuery, parkedFilter, nowMs]);

  const showBulkDispenserSelection =
    canBulkCancelDispenser &&
    (parkedFilter === 'dispenser' || parkedFilter === 'overnight');

  const visibleDispenserIds = useMemo(() => {
    return filteredParkedList
      .filter((tx) => tx.entry_source === 'DISPENSER')
      .map((tx) => tx.id);
  }, [filteredParkedList]);

  const activeSelectedDispenserIds = useMemo(() => {
    if (!showBulkDispenserSelection) {
      return [];
    }
    const visibleSet = new Set(visibleDispenserIds);
    return selectedDispenserIds.filter((id) => visibleSet.has(id));
  }, [selectedDispenserIds, showBulkDispenserSelection, visibleDispenserIds]);

  const allVisibleDispenserSelected =
    visibleDispenserIds.length > 0 &&
    visibleDispenserIds.every((id) => activeSelectedDispenserIds.includes(id));

  const handleSelectParkedFilter = (
    nextFilter: 'all' | 'overnight' | 'dispenser'
  ): void => {
    setParkedFilter(nextFilter);
    setSelectedDispenserIds([]);
    const urlFilter: 'all' | 'overnight' = nextFilter === 'overnight' ? 'overnight' : 'all';
    prevInitialParkedFilterRef.current = urlFilter;
    onParkedFilterChange?.(urlFilter);
  };

  const handleToggleDispenserSelection = (tx: ParkingTransaction): void => {
    if (!showBulkDispenserSelection || tx.entry_source !== 'DISPENSER') {
      return;
    }
    setSelectedDispenserIds((prev) =>
      prev.includes(tx.id) ? prev.filter((id) => id !== tx.id) : [...prev, tx.id]
    );
  };

  const handleToggleSelectAllDispenser = (): void => {
    if (!showBulkDispenserSelection || visibleDispenserIds.length === 0) {
      return;
    }
    if (allVisibleDispenserSelected) {
      setSelectedDispenserIds([]);
    } else {
      setSelectedDispenserIds(visibleDispenserIds.slice(0, 50));
    }
  };

  // Global keyboard shortcuts: [1-9] vehicle selection (Entry / Exit Opsi A / Edit), [F2] focus exit search, [Enter] / [Ctrl/Alt+Enter] quick pay
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (
        cancellingTx !== null ||
        emergencyGateChannel !== null ||
        isQrScannerOpen ||
        isLostTicketOpen ||
        isBulkCancelModalOpen ||
        offlineClaimTicket !== null
      ) {
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setMobileTab('exit');
        }
        window.requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return;
      }

      if ((e.ctrlKey || e.altKey) && e.key === 'Enter') {
        const activeEl = document.activeElement;
        const isEntryPlateFocused =
          activeEl instanceof HTMLElement && activeEl.id === 'entry-plate-input';
        if (!isEntryPlateFocused && selectedExitTx !== null) {
          e.preventDefault();
          completePaymentActionRef.current?.();
        }
        return;
      }

      const activeEl = document.activeElement;
      const activeTag = activeEl?.tagName;
      const isEditableOrInput =
        activeTag === 'INPUT' ||
        activeTag === 'SELECT' ||
        activeTag === 'TEXTAREA' ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable);

      if (
        isAutoGateMode &&
        e.key === 'Enter' &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey &&
        selectedExitTx !== null &&
        !isEditableOrInput &&
        activeTag !== 'BUTTON' &&
        activeTag !== 'A'
      ) {
        const missingVehicle =
          selectedExitTx.vehicle_type_id === null && exitVehicleTypeId === null;
        const matchedExitVeh =
          exitVehicleTypeId !== null
            ? (vehicles.find((v) => v.id === exitVehicleTypeId) ?? null)
            : null;
        const isDowngradeNow =
          selectedExitTx.vehicle_type_id !== null &&
          matchedExitVeh !== null &&
          matchedExitVeh.id !== selectedExitTx.vehicle_type_id &&
          matchedExitVeh.flat_rate < selectedExitTx.flat_rate;
        const missingDowngrade = isDowngradeNow && downgradeReason.trim().length < 3;
        const missingVip = paymentMethod === 'VIP' && !vipReason;
        if (activeShift && !isSubmittingExit && !missingVehicle && !missingDowngrade && !missingVip) {
          e.preventDefault();
          completePaymentActionRef.current?.();
        }
        return;
      }

      if (isEditableOrInput) {
        return;
      }

      const matchedVehicle = vehicles.find((v) => v.shortcut_key === e.key);
      if (!matchedVehicle) {
        return;
      }

      const isFocusInEntry = Boolean(entrySectionRef.current?.contains(activeEl));
      const isFocusInExit = Boolean(exitSectionRef.current?.contains(activeEl));
      const isSmallViewport =
        typeof window !== 'undefined' && window.innerWidth < 1024;

      const shouldApplyToExit =
        selectedExitTx !== null &&
        (isAutoGateMode ||
          isMobilePaymentOpen ||
          (!isFocusInEntry &&
            (selectedExitTx.vehicle_type_id === null ||
              isEditingExitVehicle ||
              isFocusInExit ||
              (isSmallViewport && mobileTab === 'exit'))));

      e.preventDefault();
      if (shouldApplyToExit && selectedExitTx) {
        setExitVehicleTypeId(matchedVehicle.id);
        if (selectedExitTx.vehicle_type_id !== null && !isEditingExitVehicle) {
          setIsEditingExitVehicle(true);
        }
      } else {
        setSelectedVehicleId(matchedVehicle.id);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    vehicles,
    cancellingTx,
    emergencyGateChannel,
    isQrScannerOpen,
    isLostTicketOpen,
    isBulkCancelModalOpen,
    offlineClaimTicket,
    selectedExitTx,
    isMobilePaymentOpen,
    isEditingExitVehicle,
    mobileTab,
    isAutoGateMode,
    exitVehicleTypeId,
    downgradeReason,
    paymentMethod,
    vipReason,
    activeShift,
    isSubmittingExit,
  ]);

  const handleEntrySubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setShowManualOverrideShortcut(false);
    setFeedback(null);

    if (!activeShift) {
      setFeedback({
        ok: false,
        text: 'Belum ada shift aktif. Buka shift terlebih dahulu di menu Manajemen Shift.',
      });
      return;
    }

    const cleanPlate = plateNumber.trim().toUpperCase();
    if (!cleanPlate) {
      setFeedback({ ok: false, text: 'Masukkan plat nomor kendaraan terlebih dahulu.' });
      plateInputRef.current?.focus();
      return;
    }

    if (!selectedVehicleId) {
      setFeedback({ ok: false, text: 'Pilih jenis kendaraan terlebih dahulu.' });
      return;
    }

    const selectedVehicle = vehicles.find((v) => v.id === selectedVehicleId);
    if (!selectedVehicle) {
      setFeedback({ ok: false, text: 'Jenis kendaraan tidak ditemukan.' });
      return;
    }

    const saveOfflineEntry = async (): Promise<void> => {
      const txId = crypto.randomUUID();
      const now = new Date();
      const entryTime = now.toISOString();
      const ticketNumber = getNextDailyTicketNumber(now);
      const billingMonth = entryTime.slice(0, 7);

      const offlineTx: ParkingTransaction = {
        id: txId,
        ticket_number: ticketNumber,
        plate_number: cleanPlate,
        vehicle_type_id: selectedVehicle.id,
        vehicle_name: selectedVehicle.name,
        flat_rate: selectedVehicle.flat_rate,
        shortcut_key: selectedVehicle.shortcut_key,
        entry_time: entryTime,
        exit_time: null,
        entry_shift_id: activeShift.id,
        exit_shift_id: null,
        status: 'PARKED',
        payment_method: null,
        amount: selectedVehicle.flat_rate,
        is_vip: 0,
        vip_reason: null,
        billing_month: billingMonth,
        created_at: entryTime,
      };

      await offlineDb.local_parked.put(offlineTx);
      await offlineDb.sync_queue.add({
        idempotencyKey: `entry:${txId}`,
        operation: 'PARKING_ENTRY',
        payload: {
          id: txId,
          ticket_number: ticketNumber,
          plate_number: cleanPlate,
          vehicle_type_id: selectedVehicle.id,
          entry_time: entryTime,
          entry_shift_id: activeShift.id,
          billing_month: billingMonth,
        },
        createdAt: entryTime,
      });
      await onQueueChanged();

      setPlateNumber('');
      setParkedList((prev) => [offlineTx, ...prev]);
      setSelectedExitTx((prev) => prev ?? offlineTx);
      setLastCompletedExit(null);

      const printRes = await dispatchTicketPrint({
        ticketNumber: offlineTx.ticket_number,
        plateNumber: offlineTx.plate_number ?? '-',
        vehicleName: offlineTx.vehicle_name ?? 'Ditentukan di Keluar',
        entryTimeFormatted: formatTicketDateTimeWib(offlineTx.entry_time),
        amount: offlineTx.flat_rate,
        receiptType: 'ENTRY',
      });

      setFeedback({
        ok: printRes.ok,
        text: `Mode Offline: Karcis ${offlineTx.ticket_number} (${offlineTx.plate_number ?? '-'}) masuk antrean sync. ${printRes.message}`,
      });
      plateInputRef.current?.focus();
    };

    setIsSubmittingEntry(true);
    try {
      if (!navigator.onLine) {
        await saveOfflineEntry();
        return;
      }

      const { transaction } = await api.parking.entry({
        plate_number: cleanPlate,
        vehicle_type_id: selectedVehicle.id,
        device_prefix: getOrCreateDevicePrefix(),
      });
      syncLocalDailySequence(transaction.ticket_number);

      await offlineDb.local_parked.put(transaction);
      setPlateNumber('');
      setParkedList((prev) => [transaction, ...prev]);
      setSelectedExitTx((prev) => prev ?? transaction);
      setLastCompletedExit(null);

      const printRes = await dispatchTicketPrint({
        ticketNumber: transaction.ticket_number,
        plateNumber: transaction.plate_number ?? '-',
        vehicleName: transaction.vehicle_name ?? 'Ditentukan di Keluar',
        entryTimeFormatted: formatTicketDateTimeWib(transaction.entry_time),
        amount: transaction.flat_rate,
        receiptType: 'ENTRY',
      });

      setFeedback({
        ok: printRes.ok,
        text: `Karcis ${transaction.ticket_number} (${transaction.plate_number ?? '-'}) tercatat. ${printRes.message}`,
      });
      plateInputRef.current?.focus();
    } catch (err) {
      if (!(err instanceof ApiClientError)) {
        await saveOfflineEntry();
      } else {
        setFeedback({
          ok: false,
          text: err.message,
        });
      }
    } finally {
      setIsSubmittingEntry(false);
    }
  };

  const selectedExitVehicle = useMemo(() => {
    if (exitVehicleTypeId === null) {
      return null;
    }
    return vehicles.find((v) => v.id === exitVehicleTypeId) ?? null;
  }, [vehicles, exitVehicleTypeId]);

  const isUpgradeCategory =
    selectedExitTx !== null &&
    selectedExitTx.vehicle_type_id !== null &&
    selectedExitVehicle !== null &&
    selectedExitVehicle.id !== selectedExitTx.vehicle_type_id &&
    selectedExitVehicle.flat_rate > selectedExitTx.flat_rate;

  const isDowngradeCategory =
    selectedExitTx !== null &&
    selectedExitTx.vehicle_type_id !== null &&
    selectedExitVehicle !== null &&
    selectedExitVehicle.id !== selectedExitTx.vehicle_type_id &&
    selectedExitVehicle.flat_rate < selectedExitTx.flat_rate;

  const effectiveExitVehicleName = selectedExitVehicle
    ? selectedExitVehicle.name
    : (selectedExitTx?.vehicle_name ?? 'Ditentukan di Keluar');

  const effectiveExitRate = selectedExitVehicle
    ? selectedExitVehicle.flat_rate
    : selectedExitTx && selectedExitTx.vehicle_type_id !== null
      ? selectedExitTx.flat_rate
      : 0;

  const isMissingOptionACategory =
    selectedExitTx !== null &&
    selectedExitTx.vehicle_type_id === null &&
    exitVehicleTypeId === null;

  const isMissingDowngradeReason =
    isDowngradeCategory && downgradeReason.trim().length < 3;

  const isMissingVipReason = paymentMethod === 'VIP' && !vipReason;

  const triggerAutoExitGateAfterPayment = async (
    ticketNumber: string,
    defaultSuccessText: string
  ): Promise<void> => {
    const shouldOpen =
      isAutoOpenExitGate || (!isAutoGateMode && shouldAutoConnectBridge());
    if (!shouldOpen) {
      setShowManualOverrideShortcut(false);
      setFeedback({ ok: true, text: defaultSuccessText });
      return;
    }

    const gateRes = await openExitGate();
    if (!gateRes.ok) {
      setShowManualOverrideShortcut(true);
      setFeedback({
        ok: false,
        text: `Pembayaran ${ticketNumber} tersimpan, namun gagal mengirim sinyal buka portal — gunakan tombol Manual Override. (${gateRes.message})`,
      });
      return;
    }

    setShowManualOverrideShortcut(false);
    setFeedback({
      ok: true,
      text: `${defaultSuccessText} Portal keluar (CH2) dibuka.`,
    });
  };

  const handleCompletePayment = async (): Promise<void> => {
    if (!selectedExitTx) return;
    setShowManualOverrideShortcut(false);
    setFeedback(null);

    if (!activeShift) {
      setFeedback({
        ok: false,
        text: 'Belum ada shift aktif. Buka shift terlebih dahulu sebelum memproses keluar.',
      });
      return;
    }

    if (selectedExitTx.vehicle_type_id === null && exitVehicleTypeId === null) {
      setFeedback({
        ok: false,
        text: 'Jenis kendaraan wajib dipilih (shortcut 1–9) untuk karcis dispenser umum.',
      });
      return;
    }

    if (isDowngradeCategory && downgradeReason.trim().length < 3) {
      setFeedback({
        ok: false,
        text: 'Alasan penurunan kategori kendaraan wajib diisi minimal 3 karakter.',
      });
      return;
    }

    if (paymentMethod === 'VIP' && !vipReason) {
      setFeedback({
        ok: false,
        text: 'Alasan Gratis / VIP wajib dipilih (Staf / Warga Lokal / Tamu Undangan).',
      });
      return;
    }

    const shouldSendVehicleTypeId =
      selectedExitTx.vehicle_type_id === null ||
      (exitVehicleTypeId !== null && exitVehicleTypeId !== selectedExitTx.vehicle_type_id);
    const trimmedDowngradeReason = downgradeReason.trim();

    const saveOfflineExit = async (): Promise<void> => {
      const exitTime = new Date().toISOString();
      const targetTx = selectedExitTx;
      await offlineDb.local_parked.delete(targetTx.id);
      await offlineDb.sync_queue.add({
        idempotencyKey: `exit:${targetTx.id}`,
        operation: 'PARKING_EXIT',
        payload: {
          transaction_id: targetTx.id,
          exit_time: exitTime,
          exit_shift_id: activeShift.id,
          payment_method: paymentMethod,
          ...(paymentMethod === 'VIP' ? { vip_reason: vipReason } : {}),
          ...(shouldSendVehicleTypeId && exitVehicleTypeId !== null
            ? { vehicle_type_id: exitVehicleTypeId }
            : {}),
          ...(isDowngradeCategory ? { downgrade_reason: trimmedDowngradeReason } : {}),
        },
        createdAt: exitTime,
      });
      await onQueueChanged();

      const remaining = parkedList.filter((item) => item.id !== targetTx.id);
      setParkedList(remaining);
      setSelectedExitTx(isAutoGateMode ? null : (remaining[0] ?? null));
      if (
        isAutoGateMode ||
        searchQuery.trim().toUpperCase() === targetTx.ticket_number.toUpperCase()
      ) {
        setSearchQuery('');
      }
      setVipReason('');
      setIsMobilePaymentOpen(false);
      setLastCompletedExit({
        ticketNumber: targetTx.ticket_number,
        plateNumber: targetTx.plate_number ?? '-',
        vehicleName: effectiveExitVehicleName,
        entryTimeFormatted: formatTicketDateTimeWib(targetTx.entry_time),
        exitTimeFormatted: formatTicketDateTimeWib(exitTime),
        amount: paymentMethod === 'VIP' ? 0 : effectiveExitRate,
        entrySource: targetTx.entry_source,
        paymentMethod,
        isVip: paymentMethod === 'VIP',
        vipReason: paymentMethod === 'VIP' ? vipReason : null,
        receiptType: 'EXIT',
      });

      await triggerAutoExitGateAfterPayment(
        targetTx.ticket_number,
        `Mode Offline: Pembayaran ${targetTx.ticket_number} (${targetTx.plate_number ?? '-'}) disimpan ke antrean sync.`
      );
      focusExitSearchInput();
    };

    setIsSubmittingExit(true);
    try {
      if (!navigator.onLine) {
        await saveOfflineExit();
        return;
      }

      const res = await api.parking.exit({
        transaction_id: selectedExitTx.id,
        payment_method: paymentMethod,
        ...(paymentMethod === 'VIP' ? { vip_reason: vipReason } : {}),
        ...(shouldSendVehicleTypeId && exitVehicleTypeId !== null
          ? { vehicle_type_id: exitVehicleTypeId }
          : {}),
        ...(isDowngradeCategory ? { downgrade_reason: trimmedDowngradeReason } : {}),
      });

      await offlineDb.local_parked.delete(selectedExitTx.id);

      if (res.activeShift) {
        onActiveShiftChange(res.activeShift);
      }

      const remaining = parkedList.filter((item) => item.id !== selectedExitTx.id);
      setParkedList(remaining);
      setSelectedExitTx(isAutoGateMode ? null : (remaining[0] ?? null));
      if (
        isAutoGateMode ||
        searchQuery.trim().toUpperCase() === selectedExitTx.ticket_number.toUpperCase()
      ) {
        setSearchQuery('');
      }
      setVipReason('');
      setIsMobilePaymentOpen(false);
      setLastCompletedExit({
        ticketNumber: res.transaction.ticket_number,
        plateNumber: res.transaction.plate_number ?? '-',
        vehicleName: res.transaction.vehicle_name ?? effectiveExitVehicleName,
        entryTimeFormatted: formatTicketDateTimeWib(res.transaction.entry_time),
        exitTimeFormatted: formatTicketDateTimeWib(
          res.transaction.exit_time ?? new Date().toISOString()
        ),
        amount: res.transaction.amount,
        entrySource: res.transaction.entry_source,
        paymentMethod: res.transaction.payment_method ?? paymentMethod,
        isVip: res.transaction.is_vip === 1 || res.transaction.payment_method === 'VIP',
        vipReason: res.transaction.vip_reason,
        receiptType: 'EXIT',
      });

      await triggerAutoExitGateAfterPayment(
        res.transaction.ticket_number,
        `Pembayaran ${res.transaction.ticket_number} (${res.transaction.plate_number ?? '-'}) selesai — ${
          res.transaction.payment_method === 'VIP'
            ? `Gratis / VIP (${res.transaction.vip_reason ?? '-'})`
            : formatRupiah(res.transaction.amount)
        }.`
      );
      focusExitSearchInput();
    } catch (err) {
      if (!(err instanceof ApiClientError)) {
        await saveOfflineExit();
      } else {
        setFeedback({
          ok: false,
          text: err.message,
        });
      }
    } finally {
      setIsSubmittingExit(false);
    }
  };

  completePaymentActionRef.current = () => {
    void handleCompletePayment();
  };

  const handleOpenBulkCancelModal = (): void => {
    if (!showBulkDispenserSelection || activeSelectedDispenserIds.length === 0) {
      return;
    }
    setBulkCancelReason('Pencetan iseng dispenser');
    setBulkCancelError(null);
    setIsBulkCancelModalOpen(true);
  };

  const handleConfirmBulkCancel = async (
    e: React.FormEvent<HTMLFormElement>
  ): Promise<void> => {
    e.preventDefault();
    if (isSubmittingBulkCancel) {
      return;
    }
    if (!showBulkDispenserSelection || activeSelectedDispenserIds.length === 0) {
      setBulkCancelError('Pilih minimal 1 karcis dispenser yang akan dibersihkan.');
      return;
    }
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setBulkCancelError(
        'Pembersihan massal karcis iseng membutuhkan koneksi online ke server.'
      );
      return;
    }

    const cleanReason = bulkCancelReason.trim();
    if (cleanReason.length < 3) {
      setBulkCancelError('Alasan pembersihan massal wajib diisi minimal 3 karakter.');
      return;
    }

    const targetIds = activeSelectedDispenserIds.slice(0, 50);
    setBulkCancelError(null);
    setIsSubmittingBulkCancel(true);
    setFeedback(null);
    try {
      const res = await api.parking.bulkCancelDispenser({
        transaction_ids: targetIds,
        reason_notes: cleanReason,
      });

      if (res.cancelled_ids.length > 0) {
        await offlineDb.local_parked.bulkDelete(res.cancelled_ids);
      }

      const cancelledSet = new Set(res.cancelled_ids);
      const remaining = parkedList.filter((item) => !cancelledSet.has(item.id));
      setParkedList(remaining);
      setSelectedExitTx((prev) =>
        prev && cancelledSet.has(prev.id) ? (remaining[0] ?? null) : prev
      );
      setSelectedDispenserIds([]);
      setIsBulkCancelModalOpen(false);

      const skippedSuffix =
        res.skipped_ids.length > 0
          ? ` (${res.skipped_ids.length} karcis dilewati karena status sudah berubah).`
          : '.';
      setFeedback({
        ok: res.cancelled_count > 0,
        text:
          res.cancelled_count > 0
            ? `${res.cancelled_count} karcis dispenser iseng berhasil dibersihkan dan dicatat di Log Audit${skippedSuffix}`
            : 'Tidak ada karcis dispenser yang dapat dibatalkan.',
      });
    } catch (err) {
      setBulkCancelError(
        err instanceof Error && err.message
          ? err.message
          : 'Gagal membersihkan karcis dispenser terpilih.'
      );
    } finally {
      setIsSubmittingBulkCancel(false);
    }
  };

  const renderEntrySourceBadges = (tx: ParkingTransaction): React.ReactNode => {
    if (tx.entry_source === 'DISPENSER') {
      return (
        <>
          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F0FDFA] border border-[#0D9488]/30 text-[11px] font-bold text-[#0F766E]">
            Dispenser
          </span>
          {tx.vehicle_type_id === null && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FFFBEB] border border-[#D97706]/40 text-[11px] font-bold text-[#B45309]">
              Belum Pilih Jenis
            </span>
          )}
        </>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F1F5F9] border border-[#CBD5E1] text-[11px] font-semibold text-[#475569]">
        Petugas
      </span>
    );
  };

  const computedTotal = selectedExitTx
    ? paymentMethod === 'VIP'
      ? 0
      : effectiveExitRate
    : 0;

  const trimmedSearchQuery = searchQuery.trim().toUpperCase();
  const hasExactTicketInParkedList =
    SIX_DIGIT_TICKET_REGEX.test(trimmedSearchQuery) &&
    parkedList.some((tx) => tx.ticket_number.toUpperCase() === trimmedSearchQuery);
  const showOfflineClaimBanner =
    !isLoadingParked &&
    SIX_DIGIT_TICKET_REGEX.test(trimmedSearchQuery) &&
    filteredParkedList.length === 0 &&
    !hasExactTicketInParkedList;

  const handleOpenOfflineClaimModal = (ticketNumber: string): void => {
    setOfflineClaimError(null);
    setOfflineClaimTicket(ticketNumber);
  };

  const handleOfflineClaimSubmit = async (
    payload: OfflineClaimSubmitPayload
  ): Promise<void> => {
    if (!activeShift) {
      setOfflineClaimError(
        'Belum ada shift aktif. Buka shift terlebih dahulu sebelum memproses klaim karcis.'
      );
      return;
    }

    const claimId = crypto.randomUUID();
    const matchedVehicle = vehicles.find((v) => v.id === payload.vehicleTypeId);

    const queueOfflineClaim = async (): Promise<void> => {
      const exitTime = new Date().toISOString();
      const offlineAmount =
        payload.paymentMethod === 'VIP' ? 0 : (matchedVehicle?.flat_rate ?? 0);

      await offlineDb.sync_queue.add({
        idempotencyKey: `offline-claim:${claimId}`,
        operation: 'OFFLINE_CLAIM',
        payload: {
          id: claimId,
          ticket_number: payload.ticketNumber,
          vehicle_type_id: payload.vehicleTypeId,
          payment_method: payload.paymentMethod,
          ...(payload.paymentMethod === 'VIP' && payload.vipReason
            ? { vip_reason: payload.vipReason }
            : {}),
          exit_shift_id: activeShift.id,
          entry_time_estimate: exitTime,
          exit_time: exitTime,
        },
        createdAt: exitTime,
      });

      const localMatches = parkedList.filter(
        (item) => item.ticket_number.toUpperCase() === payload.ticketNumber.toUpperCase()
      );
      if (localMatches.length > 0) {
        const matchIds = localMatches.map((item) => item.id);
        await offlineDb.local_parked.bulkDelete(matchIds);
        const matchIdSet = new Set(matchIds);
        const remaining = parkedList.filter((item) => !matchIdSet.has(item.id));
        setParkedList(remaining);
        setSelectedExitTx((prev) =>
          prev && matchIdSet.has(prev.id) ? (remaining[0] ?? null) : prev
        );
      }

      await onQueueChanged();
      setOfflineClaimTicket(null);
      setOfflineClaimError(null);
      setSearchQuery('');
      if (isAutoGateMode) {
        setSelectedExitTx(null);
      }
      setLastCompletedExit({
        ticketNumber: payload.ticketNumber,
        plateNumber: '-',
        vehicleName: matchedVehicle?.name ?? 'Kendaraan',
        entryTimeFormatted: formatTicketDateTimeWib(exitTime),
        exitTimeFormatted: formatTicketDateTimeWib(exitTime),
        amount: offlineAmount,
        entrySource: 'DISPENSER',
        paymentMethod: payload.paymentMethod,
        isVip: payload.paymentMethod === 'VIP',
        vipReason: payload.paymentMethod === 'VIP' ? (payload.vipReason ?? null) : null,
        receiptType: 'EXIT',
      });

      await triggerAutoExitGateAfterPayment(
        payload.ticketNumber,
        `Mode Offline: Klaim manual karcis dispenser ${payload.ticketNumber} (${matchedVehicle?.name ?? '-'}) disimpan ke antrean sync.`
      );
      focusExitSearchInput();
    };

    setIsSubmittingOfflineClaim(true);
    setOfflineClaimError(null);
    setShowManualOverrideShortcut(false);
    setFeedback(null);
    try {
      if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        await queueOfflineClaim();
        return;
      }

      const res = await api.parking.exitOfflineClaim({
        id: claimId,
        ticket_number: payload.ticketNumber,
        vehicle_type_id: payload.vehicleTypeId,
        payment_method: payload.paymentMethod,
        ...(payload.paymentMethod === 'VIP' && payload.vipReason
          ? { vip_reason: payload.vipReason }
          : {}),
        exit_shift_id: activeShift.id,
      });

      await offlineDb.local_parked.delete(res.transaction.id);
      const remaining = parkedList.filter(
        (item) =>
          item.id !== res.transaction.id &&
          item.ticket_number.toUpperCase() !== res.transaction.ticket_number.toUpperCase()
      );
      setParkedList(remaining);
      setSelectedExitTx((prev) => {
        if (isAutoGateMode) {
          return null;
        }
        return prev &&
          (prev.id === res.transaction.id ||
            prev.ticket_number.toUpperCase() === res.transaction.ticket_number.toUpperCase())
          ? (remaining[0] ?? null)
          : prev;
      });

      if (res.activeShift) {
        onActiveShiftChange(res.activeShift);
      }

      setOfflineClaimTicket(null);
      setOfflineClaimError(null);
      setSearchQuery('');
      setLastCompletedExit({
        ticketNumber: res.transaction.ticket_number,
        plateNumber: res.transaction.plate_number ?? '-',
        vehicleName: res.transaction.vehicle_name ?? matchedVehicle?.name ?? 'Kendaraan',
        entryTimeFormatted: formatTicketDateTimeWib(res.transaction.entry_time),
        exitTimeFormatted: formatTicketDateTimeWib(
          res.transaction.exit_time ?? new Date().toISOString()
        ),
        amount: res.transaction.amount,
        entrySource: res.transaction.entry_source ?? 'DISPENSER',
        paymentMethod: res.transaction.payment_method ?? payload.paymentMethod,
        isVip: res.transaction.is_vip === 1 || res.transaction.payment_method === 'VIP',
        vipReason: res.transaction.vip_reason,
        receiptType: 'EXIT',
      });

      await triggerAutoExitGateAfterPayment(
        res.transaction.ticket_number,
        `Klaim manual karcis dispenser ${res.transaction.ticket_number} (${res.transaction.vehicle_name ?? '-'}) selesai — ${
          res.transaction.payment_method === 'VIP'
            ? `Gratis / VIP (${res.transaction.vip_reason ?? '-'})`
            : formatRupiah(res.transaction.amount)
        }.`
      );
      focusExitSearchInput();
    } catch (err) {
      if (!(err instanceof ApiClientError)) {
        await queueOfflineClaim();
      } else {
        setOfflineClaimError(err.message);
      }
    } finally {
      setIsSubmittingOfflineClaim(false);
    }
  };

  const handleSelectExitVehicle = (tx: ParkingTransaction): void => {
    setSelectedExitTx(tx);
    setIsMobilePaymentOpen(true);
  };

  const selectMatchedTicketFromScanner = (tx: ParkingTransaction): void => {
    if (parkedFilter !== 'all') {
      const visibleUnderFilter =
        parkedFilter === 'overnight'
          ? isOvernightParked(tx.entry_time, nowMs)
          : tx.entry_source === 'DISPENSER';
      if (!visibleUnderFilter) {
        handleSelectParkedFilter('all');
      }
    }
    setSelectedExitTx(tx);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileTab('exit');
      setIsMobilePaymentOpen(true);
    }
    searchInputRef.current?.blur();
    window.requestAnimationFrame(() => {
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
        paymentPanelFocusRef.current?.focus();
      }
    });
  };

  const handleSearchInputChange = (nextValue: string): void => {
    setSearchQuery(nextValue);
    const trimmed = nextValue.trim().toUpperCase();
    if (SIX_DIGIT_TICKET_REGEX.test(trimmed)) {
      const exactMatches = parkedList.filter(
        (tx) => tx.ticket_number.toUpperCase() === trimmed
      );
      if (exactMatches.length === 1 && exactMatches[0]) {
        selectMatchedTicketFromScanner(exactMatches[0]);
      }
    }
  };

  const handleSearchInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key !== 'Enter') {
      return;
    }
    e.preventDefault();
    const trimmed = searchQuery.trim().toUpperCase();
    if (!trimmed) {
      return;
    }
    const exactMatches = parkedList.filter(
      (tx) => tx.ticket_number.toUpperCase() === trimmed
    );
    if (exactMatches.length === 1 && exactMatches[0]) {
      selectMatchedTicketFromScanner(exactMatches[0]);
      return;
    }
    if (filteredParkedList.length === 1 && filteredParkedList[0]) {
      selectMatchedTicketFromScanner(filteredParkedList[0]);
    }
  };

  const handleQrDetected = (ticketNumber: string): void => {
    setSearchQuery(ticketNumber);
    const exactMatches = parkedList.filter(
      (tx) => tx.ticket_number.toUpperCase() === ticketNumber.toUpperCase()
    );
    if (exactMatches.length >= 1 && exactMatches[0]) {
      selectMatchedTicketFromScanner(exactMatches[0]);
      setFeedback({
        ok: true,
        text: `Karcis ${ticketNumber} ditemukan via Scan QR.`,
      });
    } else {
      setMobileTab('exit');
      setFeedback({
        ok: false,
        text: `Nomor karcis ${ticketNumber} belum ditemukan di daftar SEDANG PARKIR.`,
      });
    }
  };

  const handleLostTicketSubmit = async (payload: LostTicketSubmitPayload): Promise<void> => {
    if (!activeShift) {
      setFeedback({
        ok: false,
        text: 'Belum ada shift aktif. Buka shift terlebih dahulu sebelum memproses karcis hilang.',
      });
      return;
    }

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setFeedback({
        ok: false,
        text: 'Proses Karcis Hilang membutuhkan koneksi online agar tarif denda dan Log Audit tercatat di server.',
      });
      return;
    }

    setIsSubmittingLostTicket(true);
    setShowManualOverrideShortcut(false);
    setFeedback(null);
    try {
      const res = await api.parking.lostTicket({
        id: crypto.randomUUID(),
        plate_number: payload.plateNumber,
        owner_note: payload.ownerNote,
        vehicle_type_id: payload.vehicleTypeId,
        payment_method: payload.paymentMethod,
        apply_fine: payload.applyFine,
        exit_shift_id: activeShift.id,
        device_prefix: getOrCreateDevicePrefix(),
      });

      await offlineDb.local_parked.delete(res.transaction.id);
      const remaining = parkedList.filter((item) => item.id !== res.transaction.id);
      setParkedList(remaining);
      setSelectedExitTx((prev) =>
        isAutoGateMode
          ? null
          : prev && prev.id === res.transaction.id
            ? (remaining[0] ?? null)
            : prev
      );
      if (isAutoGateMode) {
        setSearchQuery('');
      }

      if (res.activeShift) {
        onActiveShiftChange(res.activeShift);
      }

      const exitReceipt: EscPosTicketPayload = {
        ticketNumber: res.transaction.ticket_number,
        plateNumber: res.transaction.plate_number ?? payload.plateNumber,
        vehicleName: res.transaction.vehicle_name ?? 'Kendaraan',
        entryTimeFormatted: formatTicketDateTimeWib(res.transaction.entry_time),
        exitTimeFormatted: formatTicketDateTimeWib(
          res.transaction.exit_time ?? new Date().toISOString()
        ),
        amount: res.transaction.amount,
        lostTicketFine: res.fine_amount > 0 ? res.fine_amount : undefined,
        entrySource: res.transaction.entry_source,
        paymentMethod: res.transaction.payment_method ?? payload.paymentMethod,
        isVip: false,
        vipReason: null,
        receiptType: 'EXIT',
      };
      setLastCompletedExit(exitReceipt);
      setIsLostTicketOpen(false);

      let printNotice = '';
      if (payload.printReceipt) {
        const printRes = await dispatchTicketPrint(exitReceipt);
        printNotice = ` ${printRes.message}`;
      }

      await triggerAutoExitGateAfterPayment(
        res.transaction.ticket_number,
        `Karcis hilang ${res.transaction.plate_number ?? payload.plateNumber} (${res.transaction.ticket_number}) diproses — ${formatRupiah(res.transaction.amount)}${
          res.matched_dispenser_ticket ? ' (menutup 1 karcis dispenser tertua hari ini)' : ''
        }.${printNotice}`
      );
      focusExitSearchInput();
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error && err.message
            ? err.message
            : 'Gagal memproses karcis hilang.',
      });
    } finally {
      setIsSubmittingLostTicket(false);
    }
  };

  const handlePrintExitReceipt = async (): Promise<void> => {
    if (!lastCompletedExit) return;
    setIsPrintingExit(true);
    try {
      const printRes = await dispatchTicketPrint(lastCompletedExit);
      setFeedback({
        ok: printRes.ok,
        text: printRes.message,
      });
    } finally {
      setIsPrintingExit(false);
    }
  };

  const handleReprintTicket = async (tx: ParkingTransaction): Promise<void> => {
    if (reprintCooldownMap[tx.id]) {
      return;
    }

    const existingTimer = reprintTimersRef.current.get(tx.id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }

    setReprintCooldownMap((prev) => ({ ...prev, [tx.id]: true }));
    const timerId = window.setTimeout(() => {
      reprintTimersRef.current.delete(tx.id);
      setReprintCooldownMap((prev) => {
        const next = { ...prev };
        delete next[tx.id];
        return next;
      });
    }, 2000);
    reprintTimersRef.current.set(tx.id, timerId);

    setFeedback({
      ok: true,
      text: `Mencetak ulang karcis ${tx.ticket_number} [DUPLIKAT]...`,
    });

    const printRes = await dispatchTicketPrint({
      ticketNumber: tx.ticket_number,
      plateNumber: tx.plate_number ?? '-',
      vehicleName: tx.vehicle_name ?? 'Ditentukan di Keluar',
      entryTimeFormatted: formatTicketDateTimeWib(tx.entry_time),
      amount: tx.flat_rate,
      receiptType: 'ENTRY',
      isReprint: true,
      reprintTime: formatReprintTime(new Date()),
    });

    if (!printRes.ok) {
      setFeedback({
        ok: false,
        text: printRes.message,
      });
    }

    if (isOnline) {
      void api.parking.reprint({ transaction_id: tx.id }).catch(() => undefined);
    }
  };

  const renderPaymentCardBody = (): React.ReactNode => {
    if (!selectedExitTx) {
      return (
        <div className="py-4 text-center text-sm text-[#475569]">
          Pilih salah satu kendaraan dari daftar{' '}
          <span className="font-semibold">SEDANG PARKIR</span> untuk memproses pembayaran keluar.
        </div>
      );
    }

    const showVehiclePickerGrid =
      selectedExitTx.vehicle_type_id === null || isEditingExitVehicle;

    return (
      <>
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#475569]">
              Detail Pembayaran • {selectedExitTx.ticket_number}
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span className="font-mono-tabular text-xl font-extrabold text-[#0F172A]">
                {selectedExitTx.plate_number || 'Tanpa Plat'}
              </span>
              {renderEntrySourceBadges(selectedExitTx)}
            </div>

            {selectedExitTx.vehicle_type_id !== null && (
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <span className="px-2.5 py-0.5 rounded-md bg-[#FFFFFF] border border-[#E2E8F0] text-xs font-bold text-[#0F172A]">
                  {effectiveExitVehicleName}
                </span>
                <button
                  type="button"
                  onClick={() => setIsEditingExitVehicle((prev) => !prev)}
                  className="min-h-[30px] px-2.5 rounded-md border border-[#CBD5E1] bg-[#FFFFFF] hover:bg-[#EFF6FF] hover:border-[#2563EB]/40 text-xs font-semibold text-[#2563EB] transition-colors"
                >
                  {isEditingExitVehicle ? 'Tutup Ubah Jenis' : 'Ubah Jenis'}
                </button>
                {isUpgradeCategory && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#DCFCE7] border border-[#16A34A]/30 text-[11px] font-bold text-[#15803D]">
                    Upgrade Kategori
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="text-left sm:text-right shrink-0">
            <p className="text-xs font-semibold text-[#475569]">Total Tagihan</p>
            <p className="font-mono-tabular text-2xl font-extrabold text-[#0F172A]">
              {isMissingOptionACategory ? 'Pilih Jenis' : formatRupiah(computedTotal)}
            </p>
          </div>
        </div>

        {showVehiclePickerGrid && (
          <div
            className={`p-3.5 rounded-lg border space-y-2.5 ${
              selectedExitTx.vehicle_type_id === null
                ? 'border-2 border-[#2563EB]/45 bg-[#EFF6FF]/65'
                : 'border-[#CBD5E1] bg-[#FFFFFF]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span
                className={`text-xs font-bold uppercase tracking-wider ${
                  selectedExitTx.vehicle_type_id === null
                    ? 'text-[#1D4ED8]'
                    : 'text-[#0F172A]'
                }`}
              >
                {selectedExitTx.vehicle_type_id === null
                  ? 'Wajib Pilih Jenis Kendaraan'
                  : 'Ubah Kategori Kendaraan'}
              </span>
              <span className="text-[11px] font-medium text-[#475569]">
                Tekan [1–9] atau ketuk
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {vehicles.map((vehicle) => {
                const isSelected = exitVehicleTypeId === vehicle.id;
                return (
                  <button
                    key={vehicle.id}
                    type="button"
                    onClick={() => setExitVehicleTypeId(vehicle.id)}
                    className={`min-h-[58px] p-2.5 rounded-lg text-left transition-all min-w-0 ${
                      isSelected
                        ? 'border-2 border-[#2563EB] bg-[#FFFFFF] shadow-sm'
                        : 'border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`inline-flex items-center justify-center min-w-[24px] h-5 px-1.5 rounded border font-mono-tabular text-[11px] font-bold shrink-0 ${
                          isSelected
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]'
                        }`}
                      >
                        [{vehicle.shortcut_key}]
                      </span>
                      <span className="font-mono-tabular text-xs font-bold text-[#2563EB] truncate">
                        {formatRupiah(vehicle.flat_rate)}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-[#0F172A] mt-1 truncate">
                      {vehicle.name}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {isDowngradeCategory && selectedExitVehicle && (
          <div className="p-3.5 rounded-lg border-2 border-orange-400 bg-orange-50 text-orange-950 space-y-2.5">
            <div className="flex items-start gap-2 text-xs font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 text-orange-600 mt-0.5" />
              <div className="min-w-0">
                <p className="font-bold">
                  Penurunan Kategori: {selectedExitTx.vehicle_name ?? '-'} →{' '}
                  {selectedExitVehicle.name}
                </p>
                <p className="text-[11px] text-orange-900 mt-0.5">
                  Tarif turun dari {formatRupiah(selectedExitTx.flat_rate)} menjadi{' '}
                  {formatRupiah(selectedExitVehicle.flat_rate)}. Alasan wajib dicatat di Log
                  Audit.
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="exit-downgrade-reason-input"
                className="block text-xs font-bold text-orange-950 mb-1"
              >
                Alasan Penurunan Kategori <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="exit-downgrade-reason-input"
                type="text"
                maxLength={160}
                value={downgradeReason}
                onChange={(e) => setDowngradeReason(e.target.value)}
                placeholder="Contoh: Salah input saat masuk, kendaraan sebenarnya Motor"
                className="w-full min-h-[44px] px-3 rounded-lg border border-orange-300 bg-[#FFFFFF] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-600"
              />
              {downgradeReason.trim().length > 0 && downgradeReason.trim().length < 3 && (
                <p className="text-[11px] font-semibold text-[#DC2626] mt-1">
                  Masukkan minimal 3 karakter alasan penurunan kategori.
                </p>
              )}
            </div>
          </div>
        )}

        {isOvernightParked(selectedExitTx.entry_time, nowMs) && (
          <div className="p-3 rounded-lg border border-[#D97706]/40 bg-[#FEF3C7] text-[#92400E] text-xs font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
            <span>
              Kendaraan ini tercatat masuk sejak{' '}
              <span className="font-mono-tabular font-bold">
                {formatEntryDateTimeFull(selectedExitTx.entry_time)}
              </span>{' '}
              ({formatParkedDuration(selectedExitTx.entry_time, nowMs)}). Tarif tetap flat sesuai
              kategori.
            </span>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setPaymentMethod('CASH')}
            className={`min-h-[44px] px-2 sm:px-3 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all min-w-0 ${
              paymentMethod === 'CASH'
                ? 'bg-[#16A34A] text-white border-2 border-[#16A34A]'
                : 'bg-[#FFFFFF] text-[#0F172A] border border-[#E2E8F0] hover:bg-[#DCFCE7]/40'
            }`}
          >
            <Banknote className="w-4 h-4 shrink-0" />
            <span className="truncate">Tunai</span>
          </button>

          <button
            type="button"
            onClick={() => setPaymentMethod('QRIS')}
            className={`min-h-[44px] px-2 sm:px-3 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all min-w-0 ${
              paymentMethod === 'QRIS'
                ? 'bg-[#2563EB] text-white border-2 border-[#2563EB]'
                : 'bg-[#FFFFFF] text-[#0F172A] border border-[#E2E8F0] hover:bg-[#EFF6FF]'
            }`}
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span className="truncate">QRIS Statis</span>
          </button>

          <button
            type="button"
            onClick={() => setPaymentMethod('VIP')}
            className={`min-h-[44px] px-2 sm:px-3 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all min-w-0 ${
              paymentMethod === 'VIP'
                ? 'bg-[#7C3AED] text-white border-2 border-[#7C3AED]'
                : 'bg-[#FFFFFF] text-[#0F172A] border border-[#E2E8F0] hover:bg-[#F3E8FF]/60'
            }`}
          >
            <Crown className="w-4 h-4 shrink-0" />
            <span className="truncate">Gratis / VIP</span>
          </button>
        </div>

        {paymentMethod === 'CASH' && !isMissingOptionACategory && (
          <CashTenderCalculator
            totalAmount={computedTotal}
            cashReceived={cashReceived}
            onCashReceivedChange={setCashReceived}
            inputId="exit-cash-received-input"
          />
        )}

        {paymentMethod === 'QRIS' && !isMissingOptionACategory && (
          <QrisContrastCard amount={computedTotal} />
        )}

        {paymentMethod === 'VIP' && (
          <div>
            <label
              htmlFor="vip-reason-select"
              className="block text-xs font-semibold text-[#5B21B6] mb-1.5"
            >
              Alasan Gratis / VIP (Wajib Dipilih)
            </label>
            <select
              id="vip-reason-select"
              value={vipReason}
              onChange={(e) => setVipReason(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#7C3AED]/50 bg-[#FFFFFF] text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#7C3AED]"
            >
              <option value="">-- Pilih Alasan --</option>
              {VIP_REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </div>
        )}

        <button
          type="button"
          disabled={
            isSubmittingExit ||
            !activeShift ||
            isMissingOptionACategory ||
            isMissingDowngradeReason ||
            isMissingVipReason
          }
          onClick={() => void handleCompletePayment()}
          className="w-full min-h-[48px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-headline font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>
            {isSubmittingExit
              ? 'Menyimpan...'
              : isMissingOptionACategory
                ? 'Pilih Jenis Kendaraan Dahulu'
                : isMissingDowngradeReason
                  ? 'Isi Alasan Penurunan Kategori'
                  : isMissingVipReason
                    ? 'Pilih Alasan Gratis / VIP'
                    : isAutoOpenExitGate
                      ? 'Sudah Dibayar & Buka Portal Keluar'
                      : 'Selesaikan Pembayaran'}
            {!isSubmittingExit &&
              !isMissingOptionACategory &&
              !isMissingDowngradeReason &&
              !isMissingVipReason && (
                <span className="hidden lg:inline text-xs font-semibold opacity-80 ml-1">
                  {isAutoOpenExitGate ? '[Enter]' : '[Ctrl+Enter]'}
                </span>
              )}
          </span>
        </button>
      </>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {!activeShift && (
        <div className="p-4 rounded-lg border border-[#D97706]/50 bg-[#FEF3C7] text-[#78350F] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm font-semibold">
            <AlertTriangle className="w-5 h-5 shrink-0 text-[#D97706]" />
            <span>
              Belum ada shift aktif (OPEN). Petugas wajib membuka shift sebelum mencetak karcis
              masuk atau memproses pembayaran keluar.
            </span>
          </div>
          <button
            type="button"
            onClick={onGoToShifts}
            className="min-h-[44px] px-4 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-sm font-semibold transition-colors"
          >
            Buka Shift Sekarang
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-sm font-semibold flex flex-wrap items-center justify-between gap-3 ${
            feedback.ok
              ? 'border-[#16A34A]/40 bg-[#DCFCE7] text-[#14532D]'
              : 'border-[#DC2626]/40 bg-[#FEF2F2] text-[#991B1B]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {feedback.ok ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 text-[#16A34A]" />
            ) : (
              <AlertTriangle className="w-5 h-5 shrink-0 text-[#DC2626]" />
            )}
            <span>{feedback.text}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {showManualOverrideShortcut && (
              <button
                type="button"
                onClick={() => setEmergencyGateChannel('CH2')}
                className="min-h-[38px] px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <DoorOpen className="w-3.5 h-3.5" />
                <span>Manual Override CH2</span>
              </button>
            )}
            {lastCompletedExit && (
              <button
                type="button"
                disabled={isPrintingExit}
                onClick={() => void handlePrintExitReceipt()}
                className="min-h-[38px] px-3.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-60"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isPrintingExit ? 'Mencetak...' : 'Cetak Struk Keluar'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Segmented Tab untuk Mobile & Tablet (< lg) */}
      <div className="lg:hidden grid grid-cols-2 p-1 rounded-lg bg-[#E2E8F0]/70 border border-[#E2E8F0] gap-1">
        <button
          type="button"
          onClick={() => setMobileTab('entry')}
          className={`min-h-[44px] px-3 rounded-md text-sm font-bold transition-colors ${
            mobileTab === 'entry'
              ? 'bg-[#FFFFFF] text-[#2563EB] shadow-sm'
              : 'text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          {isAutoGateMode ? 'Status Masuk' : 'Kendaraan Masuk'}
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('exit')}
          className={`min-h-[44px] px-3 rounded-md text-sm font-bold transition-colors ${
            mobileTab === 'exit'
              ? 'bg-[#FFFFFF] text-[#2563EB] shadow-sm'
              : 'text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          {isAutoGateMode
            ? `Keluar (${parkedList.length})`
            : `Kendaraan Keluar (${parkedList.length})`}
        </button>
      </div>

      {/* Split View 2 Kolom di Desktop: Mode 1 (5/7) vs Mode 3 AUTO_GATE_BRIDGE (4/8) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* PANEL KIRI */}
        <section
          ref={entrySectionRef}
          className={`${mobileTab === 'entry' ? 'block' : 'hidden'} lg:block ${
            isAutoGateMode ? 'lg:col-span-4' : 'lg:col-span-5'
          } bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden`}
        >
          {isAutoGateMode ? (
            <>
              <div className="px-4 sm:px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Radio
                    className={`w-5 h-5 shrink-0 ${
                      bridgeWsState === 'connected' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                    }`}
                  />
                  <h2 className="font-headline text-sm sm:text-base font-bold text-[#0F172A] truncate">
                    Status Pintu Masuk Otomatis
                  </h2>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 border ${
                    bridgeWsState === 'connected'
                      ? 'bg-[#DCFCE7] border-[#16A34A]/40 text-[#14532D]'
                      : bridgeWsState === 'connecting'
                        ? 'bg-[#FEF3C7] border-[#D97706]/40 text-[#92400E]'
                        : 'bg-[#FEF2F2] border-[#DC2626]/40 text-[#991B1B]'
                  }`}
                >
                  {bridgeWsState === 'connected'
                    ? 'ONLINE'
                    : bridgeWsState === 'connecting'
                      ? 'MENGHUBUNGKAN'
                      : 'TERPUTUS'}
                </span>
              </div>

              <div className="p-4 sm:p-5 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs">
                    <span className="font-semibold text-[#475569]">Local Hardware Bridge</span>
                    <span
                      className={`font-bold ${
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
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs">
                    <span className="font-semibold text-[#475569]">Tombol Arcade (Arduino)</span>
                    <span
                      className={`font-mono-tabular font-bold truncate ${
                        bridgeStatus?.arduino.connected ? 'text-[#15803D]' : 'text-[#DC2626]'
                      }`}
                    >
                      {bridgeStatus?.arduino.connected
                        ? bridgeStatus.arduino.activePort || 'Aktif'
                        : 'Terputus'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs">
                    <span className="font-semibold text-[#475569]">Printer Thermal</span>
                    <span className="font-bold text-[#0F172A] truncate max-w-[170px]">
                      {bridgeStatus?.printer
                        ? `${bridgeStatus.printer.mode.toUpperCase()} • ${
                            bridgeStatus.printer.usbPrinterName || bridgeStatus.printer.target || '-'
                          }`
                        : 'Belum Terdeteksi'}
                    </span>
                  </div>
                </div>

                {lastAutoGateError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/40 text-xs font-semibold text-[#991B1B] flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 text-[#DC2626] mt-0.5" />
                    <span className="min-w-0 leading-relaxed">{lastAutoGateError}</span>
                  </div>
                )}

                <div className="p-3.5 rounded-lg border border-[#2563EB]/25 bg-[#EFF6FF]/60 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#1E3A8A]">
                    Karcis Terakhir Otomatis
                  </p>
                  {lastAutoGateEntry ? (
                    <>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono-tabular text-2xl font-extrabold tracking-wider text-[#0F172A]">
                          #{lastAutoGateEntry.ticketNumber}
                        </span>
                        <span className="font-mono-tabular text-xs font-semibold text-[#475569]">
                          {formatTicketDateTimeWib(lastAutoGateEntry.entryTime)}
                        </span>
                      </div>
                      <p
                        className={`text-xs font-semibold ${
                          lastAutoGateEntry.gateOpened && !lastAutoGateEntry.warning
                            ? 'text-[#15803D]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {lastAutoGateEntry.warning
                          ? lastAutoGateEntry.warning
                          : lastAutoGateEntry.gateOpened
                            ? 'Portal Masuk (CH1) terbuka'
                            : 'Karcis tercetak (status CH1 tidak diketahui)'}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-medium text-[#475569]">
                      Menunggu tekanan tombol arcade di pintu masuk...
                    </p>
                  )}
                </div>

                <div className="space-y-2 pt-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                    Buka Portal Darurat (Audit Wajib)
                  </p>
                  <button
                    type="button"
                    onClick={() => setEmergencyGateChannel('CH1')}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border-2 border-[#D97706]/60 bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#78350F] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <DoorOpen className="w-4 h-4 shrink-0 text-[#D97706]" />
                    <span>Buka Portal Darurat Masuk (CH1)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmergencyGateChannel('CH2')}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border-2 border-[#DC2626]/50 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <DoorOpen className="w-4 h-4 shrink-0 text-[#DC2626]" />
                    <span>Buka Portal Darurat Keluar (CH2)</span>
                  </button>
                </div>

                <div className="border-t border-[#E2E8F0] pt-3">
                  <button
                    type="button"
                    onClick={() => setShowManualEntryInAutoGate((prev) => !prev)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-xs font-bold text-[#334155] flex items-center justify-between gap-2 transition-colors"
                  >
                    <span>Input Masuk Manual (Cadangan)</span>
                    {showManualEntryInAutoGate ? (
                      <ChevronUp className="w-4 h-4 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    )}
                  </button>

                  {showManualEntryInAutoGate && (
                    <form
                      className="pt-4 space-y-4"
                      onSubmit={(e) => void handleEntrySubmit(e)}
                    >
                      <div>
                        <label
                          htmlFor="entry-plate-input"
                          className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                        >
                          Plat Nomor Kendaraan
                        </label>
                        <input
                          ref={plateInputRef}
                          id="entry-plate-input"
                          type="text"
                          value={plateNumber}
                          onChange={(e) => setPlateNumber(e.target.value.toUpperCase())}
                          placeholder="B 1234 XYZ"
                          className="w-full min-h-[48px] px-3.5 rounded-lg border-2 border-[#E2E8F0] bg-[#F8FAFC] font-mono-tabular text-lg font-extrabold uppercase tracking-wider text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:bg-[#FFFFFF]"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {vehicles.map((vehicle) => {
                          const isSelected = selectedVehicleId === vehicle.id;
                          return (
                            <button
                              key={vehicle.id}
                              type="button"
                              onClick={() => setSelectedVehicleId(vehicle.id)}
                              className={`min-h-[58px] p-2.5 rounded-lg text-left transition-all ${
                                isSelected
                                  ? 'border-2 border-[#2563EB] bg-[#EFF6FF]'
                                  : 'border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-bold text-[#0F172A] truncate">
                                  {vehicle.name}
                                </span>
                              </div>
                              <span className="font-mono-tabular text-xs font-extrabold text-[#2563EB]">
                                {formatRupiah(vehicle.flat_rate)}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmittingEntry || !activeShift}
                        className="w-full min-h-[44px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-headline font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <Printer className="w-4 h-4" />
                        <span>
                          {isSubmittingEntry ? 'Mencetak Karcis...' : 'Cetak Karcis Manual'}
                        </span>
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="px-4 sm:px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Ticket className="w-5 h-5 text-[#2563EB]" />
                  <h2 className="font-headline text-base font-bold text-[#0F172A]">
                    Kendaraan Masuk (Entry)
                  </h2>
                </div>
                <span className="text-xs font-medium text-[#475569]">Tarif Flat</span>
              </div>

              <form className="p-4 sm:p-6 space-y-5" onSubmit={(e) => void handleEntrySubmit(e)}>
                <div>
                  <label
                    htmlFor="entry-plate-input"
                    className="block text-sm font-semibold text-[#0F172A] mb-2"
                  >
                    Plat Nomor Kendaraan
                  </label>
                  <input
                    ref={plateInputRef}
                    id="entry-plate-input"
                    type="text"
                    autoFocus={!isAutoGateMode}
                    value={plateNumber}
                    onChange={(e) => setPlateNumber(e.target.value.toUpperCase())}
                    placeholder="B 1234 XYZ"
                    className="w-full min-h-[56px] sm:min-h-[60px] px-4 rounded-lg border-2 border-[#E2E8F0] bg-[#F8FAFC] font-mono-tabular text-xl sm:text-2xl font-extrabold uppercase tracking-wider text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:bg-[#FFFFFF]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-semibold text-[#0F172A]">
                      Pilih Jenis Kendaraan
                    </span>
                    <span className="hidden lg:inline text-xs text-[#475569]">
                      Tekan shortcut [1–4]
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {vehicles.slice(0, 4).map((vehicle) => {
                      const isSelected = selectedVehicleId === vehicle.id;
                      return (
                        <button
                          key={vehicle.id}
                          type="button"
                          onClick={() => setSelectedVehicleId(vehicle.id)}
                          className={`relative min-h-[84px] sm:min-h-[88px] p-3.5 sm:p-4 rounded-lg text-left transition-all flex flex-col justify-between ${
                            isSelected
                              ? 'border-2 border-[#2563EB] bg-[#EFF6FF]'
                              : 'border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                          }`}
                        >
                          <span
                            className={`hidden lg:inline-flex absolute top-2.5 right-2.5 items-center justify-center min-w-[26px] h-6 px-1.5 rounded font-mono-tabular text-xs font-bold border ${
                              isSelected
                                ? 'bg-[#2563EB] text-white border-[#2563EB]'
                                : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                            }`}
                          >
                            [{vehicle.shortcut_key}]
                          </span>

                          <span className="text-sm font-bold text-[#0F172A] lg:pr-8">
                            {vehicle.name}
                          </span>
                          <span className="font-mono-tabular text-base font-extrabold text-[#2563EB] mt-1">
                            {formatRupiah(vehicle.flat_rate)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingEntry || !activeShift}
                  className="w-full min-h-[48px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-headline font-bold text-base inline-flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <Printer className="w-5 h-5" />
                  <span>
                    {isSubmittingEntry ? 'Mencetak Karcis...' : 'Cetak Karcis Masuk'}
                    {!isSubmittingEntry && <span className="hidden lg:inline"> [Enter]</span>}
                  </span>
                </button>
              </form>
            </>
          )}
        </section>

        {/* PANEL KANAN: Mode 1 (7 cols) vs Mode 3 AUTO_GATE_BRIDGE (8 cols) */}
        <section
          ref={exitSectionRef}
          className={`${mobileTab === 'exit' ? 'flex' : 'hidden'} lg:flex ${
            isAutoGateMode ? 'lg:col-span-8' : 'lg:col-span-7'
          } bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden flex-col`}
        >
          <div className="px-4 sm:px-6 py-4 border-b border-[#E2E8F0] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-headline text-base font-bold text-[#0F172A]">
                Kendaraan Keluar &amp; Pembayaran (Exit)
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-1 rounded-full bg-[#EFF6FF] text-[#1E3A8A] font-mono-tabular text-xs font-bold">
                  {parkedList.length} SEDANG PARKIR
                </span>
                <button
                  type="button"
                  onClick={() => setIsLostTicketOpen(true)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>Karcis Hilang</span>
                </button>
                <button
                  type="button"
                  disabled={isLoadingParked}
                  onClick={() => void loadInitialData()}
                  title="Muat ulang daftar kendaraan parkir"
                  aria-label="Muat ulang daftar kendaraan parkir"
                  className="min-h-[36px] px-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingParked ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
              </div>
            </div>

            {latestDispenserPrintToday && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#CBD5E1] text-[#334155] text-[11px] font-semibold">
                  <Clock className="w-3 h-3 text-[#2563EB] shrink-0" />
                  <span>Dispenser terakhir cetak: {latestDispenserPrintToday}</span>
                </span>
              </div>
            )}
          </div>

          <div className="p-4 sm:p-6 space-y-5">
            {/* Search Bar + Kamera Scan QR */}
            <div className="flex items-stretch gap-2 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-5 h-5 text-[#475569] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  id="searchExitInput"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => handleSearchInputChange(e.target.value)}
                  onKeyDown={handleSearchInputKeyDown}
                  placeholder="Cari No. Karcis (110001) atau Plat Nomor..."
                  className="w-full min-h-[48px] pl-11 pr-14 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-sm font-medium text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#2563EB] focus:bg-[#FFFFFF]"
                />
                {searchQuery.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Bersihkan pencarian karcis"
                    className="w-8 h-8 rounded-md text-[#64748B] hover:bg-[#E2E8F0]/60 inline-flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : (
                  <span className="hidden lg:inline-flex items-center px-2 py-0.5 rounded border border-[#E2E8F0] bg-[#FFFFFF] font-mono-tabular text-[11px] font-bold text-[#475569] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    F2
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsQrScannerOpen(true)}
                aria-label="Scan QR Karcis via Kamera"
                className="min-h-[48px] px-3 sm:px-3.5 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap transition-colors"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>Scan QR</span>
              </button>
            </div>

            {showOfflineClaimBanner && (
              <div className="p-3.5 rounded-lg border-2 border-[#2563EB]/35 bg-[#EFF6FF] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <Ticket className="w-5 h-5 text-[#2563EB] shrink-0 mt-0.5" />
                  <p className="text-xs sm:text-sm font-semibold text-[#1E3A8A] min-w-0 break-words">
                    Nomor karcis{' '}
                    <span className="font-mono-tabular font-extrabold">
                      [{trimmedSearchQuery}]
                    </span>{' '}
                    belum ditemukan (kemungkinan dispenser sedang offline).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenOfflineClaimModal(trimmedSearchQuery)}
                  className="w-full sm:w-auto min-h-[42px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
                >
                  <Ticket className="w-4 h-4 shrink-0" />
                  <span>Proses Karcis Dispenser Manual</span>
                </button>
              </div>
            )}

            {/* Filter Pill Khusus */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSelectParkedFilter('all')}
                className={`min-h-[38px] px-3 rounded-full text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                  parkedFilter === 'all'
                    ? 'bg-[#2563EB] border-[#2563EB] text-white'
                    : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <span>Semua</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full font-mono-tabular text-[11px] font-bold ${
                    parkedFilter === 'all'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#F1F5F9] text-[#0F172A]'
                  }`}
                >
                  {parkedList.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectParkedFilter('overnight')}
                className={`min-h-[38px] px-3 rounded-full text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                  parkedFilter === 'overnight'
                    ? 'bg-[#D97706] border-[#D97706] text-white'
                    : overnightCount > 0
                      ? 'bg-amber-50 border-amber-400 text-amber-900 hover:bg-amber-100/70'
                      : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>Menginap &gt;24 Jam</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full font-mono-tabular text-[11px] font-bold ${
                    parkedFilter === 'overnight'
                      ? 'bg-white/25 text-white'
                      : overnightCount > 0
                        ? 'bg-[#D97706] text-white'
                        : 'bg-[#F1F5F9] text-[#475569]'
                  }`}
                >
                  {overnightCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectParkedFilter('dispenser')}
                className={`min-h-[38px] px-3 rounded-full text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                  parkedFilter === 'dispenser'
                    ? 'bg-[#0F766E] border-[#0F766E] text-white'
                    : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <Ticket className="w-3.5 h-3.5 shrink-0" />
                <span>Dispenser</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full font-mono-tabular text-[11px] font-bold ${
                    parkedFilter === 'dispenser'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#F0FDFA] text-[#0F766E]'
                  }`}
                >
                  {dispenserCount}
                </span>
              </button>
            </div>

            {showBulkDispenserSelection && (
              <div className="p-3 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] cursor-pointer select-none min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={allVisibleDispenserSelected}
                    disabled={visibleDispenserIds.length === 0}
                    onChange={handleToggleSelectAllDispenser}
                    className="w-4 h-4 rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E] disabled:opacity-50"
                  />
                  <span>
                    Pilih Semua Dispenser Tampil ({visibleDispenserIds.length})
                  </span>
                </label>

                <button
                  type="button"
                  disabled={activeSelectedDispenserIds.length === 0 || isSubmittingBulkCancel}
                  onClick={handleOpenBulkCancelModal}
                  className="min-h-[38px] px-3 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Bersihkan Karcis Iseng ({activeSelectedDispenserIds.length})
                  </span>
                </button>
              </div>
            )}

            {/* Mobile Card List (< md) */}
            <div className="md:hidden space-y-2.5">
              {isLoadingParked ? (
                <div className="p-6 text-center text-sm text-[#475569] border border-[#E2E8F0] rounded-lg">
                  Memuat kendaraan sedang parkir...
                </div>
              ) : filteredParkedList.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#475569] border border-[#E2E8F0] rounded-lg">
                  Tidak ada kendaraan berstatus SEDANG PARKIR.
                </div>
              ) : (
                filteredParkedList.map((tx) => {
                  const isPicked = selectedExitTx?.id === tx.id;
                  const isOvernight = isOvernightParked(tx.entry_time, nowMs);
                  const durationLabel = formatParkedDuration(tx.entry_time, nowMs);
                  const isDispenserSelectable =
                    showBulkDispenserSelection && tx.entry_source === 'DISPENSER';
                  const isDispenserChecked =
                    isDispenserSelectable && activeSelectedDispenserIds.includes(tx.id);
                  return (
                    <div
                      key={tx.id}
                      className={`p-3.5 rounded-lg border transition-colors ${
                        isOvernight ? 'border-l-4 border-l-amber-500 ' : ''
                      }${
                        isPicked
                          ? isOvernight
                            ? 'border-[#2563EB] bg-amber-50/70'
                            : 'border-[#2563EB] bg-[#EFF6FF]/60'
                          : isOvernight
                            ? 'border-[#E2E8F0] bg-amber-50/60'
                            : 'border-[#E2E8F0] bg-[#FFFFFF]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {isDispenserSelectable && (
                            <label className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center shrink-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isDispenserChecked}
                                onChange={() => handleToggleDispenserSelection(tx)}
                                aria-label={`Pilih karcis dispenser ${tx.ticket_number}`}
                                className="w-4 h-4 rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E]"
                              />
                            </label>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono-tabular text-base font-extrabold text-[#0F172A]">
                                {tx.plate_number || 'Tanpa Plat'}
                              </span>
                              {renderEntrySourceBadges(tx)}
                              {isOvernight && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF3C7] border border-[#D97706]/40 text-[#92400E] font-mono-tabular text-[11px] font-bold">
                                  <AlertTriangle className="w-3 h-3 shrink-0 text-[#D97706]" />
                                  <span>Menginap • {durationLabel}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[#475569] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-mono-tabular font-semibold text-[#0F172A]">
                                {tx.ticket_number}
                              </span>
                              <span>•</span>
                              <span>{tx.vehicle_name || 'Ditentukan di Keluar'}</span>
                              <span>•</span>
                              <span className="font-mono-tabular">
                                {formatEntryDateTimeShort(tx.entry_time, nowMs)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={Boolean(reprintCooldownMap[tx.id])}
                          onClick={() => void handleReprintTicket(tx)}
                          aria-label={`Cetak ulang karcis ${tx.ticket_number}`}
                          className="min-h-[44px] px-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Printer className="w-4 h-4 shrink-0" />
                          <span>Cetak Ulang</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancellingTx(tx)}
                          aria-label={`Batalkan karcis ${tx.ticket_number}`}
                          className="min-h-[44px] px-2.5 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors"
                        >
                          <XCircle className="w-4 h-4 shrink-0" />
                          <span>Batalkan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectExitVehicle(tx)}
                          className="flex-1 min-h-[44px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center transition-colors"
                        >
                          Proses Keluar
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop & Tablet Table (md:) */}
            <div className="hidden md:block border border-[#E2E8F0] rounded-lg overflow-hidden">
              <div className="max-h-60 overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                    <tr>
                      {showBulkDispenserSelection && (
                        <th className="py-2.5 px-2.5 w-10 text-center">
                          <input
                            type="checkbox"
                            checked={allVisibleDispenserSelected}
                            disabled={visibleDispenserIds.length === 0}
                            onChange={handleToggleSelectAllDispenser}
                            aria-label="Pilih semua karcis dispenser tampil"
                            className="w-4 h-4 rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E] disabled:opacity-50"
                          />
                        </th>
                      )}
                      <th className="py-2.5 px-3">No. Karcis</th>
                      <th className="py-2.5 px-2.5">Plat Nomor</th>
                      <th className="py-2.5 px-2.5">Jenis</th>
                      <th className="py-2.5 px-2.5">Masuk</th>
                      <th className="py-2.5 px-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] text-sm">
                    {isLoadingParked ? (
                      <tr>
                        <td
                          colSpan={showBulkDispenserSelection ? 6 : 5}
                          className="py-6 px-4 text-center text-[#475569]"
                        >
                          Memuat kendaraan sedang parkir...
                        </td>
                      </tr>
                    ) : filteredParkedList.length === 0 ? (
                      <tr>
                        <td
                          colSpan={showBulkDispenserSelection ? 6 : 5}
                          className="py-6 px-4 text-center text-[#475569]"
                        >
                          Tidak ada kendaraan berstatus SEDANG PARKIR.
                        </td>
                      </tr>
                    ) : (
                      filteredParkedList.map((tx) => {
                        const isPicked = selectedExitTx?.id === tx.id;
                        const isOvernight = isOvernightParked(tx.entry_time, nowMs);
                        const durationLabel = formatParkedDuration(tx.entry_time, nowMs);
                        const isDispenserRow = tx.entry_source === 'DISPENSER';
                        const isDispenserChecked =
                          showBulkDispenserSelection &&
                          isDispenserRow &&
                          activeSelectedDispenserIds.includes(tx.id);
                        return (
                          <tr
                            key={tx.id}
                            className={`${
                              isOvernight ? 'border-l-4 border-l-amber-500 ' : ''
                            }${
                              isPicked
                                ? isOvernight
                                  ? 'bg-amber-50/80'
                                  : 'bg-[#EFF6FF]/70'
                                : isOvernight
                                  ? 'bg-amber-50/60 hover:bg-amber-50/90 transition-colors'
                                  : 'hover:bg-[#F8FAFC] transition-colors'
                            }`}
                          >
                            {showBulkDispenserSelection && (
                              <td className="py-2.5 px-2.5 text-center">
                                {isDispenserRow ? (
                                  <input
                                    type="checkbox"
                                    checked={isDispenserChecked}
                                    onChange={() => handleToggleDispenserSelection(tx)}
                                    aria-label={`Pilih karcis dispenser ${tx.ticket_number}`}
                                    className="w-4 h-4 rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E]"
                                  />
                                ) : (
                                  <span className="text-xs text-[#94A3B8]">—</span>
                                )}
                              </td>
                            )}
                            <td className="py-2.5 px-3 font-mono-tabular font-semibold text-[#0F172A] whitespace-nowrap">
                              {tx.ticket_number}
                            </td>
                            <td className="py-2.5 px-2.5 font-mono-tabular font-bold text-[#0F172A]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>{tx.plate_number || 'Tanpa Plat'}</span>
                                {renderEntrySourceBadges(tx)}
                              </div>
                              {isOvernight && (
                                <div className="mt-1">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF3C7] border border-[#D97706]/40 text-[#92400E] font-mono-tabular text-[11px] font-bold whitespace-nowrap">
                                    <AlertTriangle className="w-3 h-3 shrink-0 text-[#D97706]" />
                                    <span>Menginap • {durationLabel}</span>
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-xs text-[#475569]">
                              {tx.vehicle_name || 'Ditentukan di Keluar'}
                            </td>
                            <td className="py-2.5 px-2.5 font-mono-tabular text-xs text-[#475569] whitespace-nowrap">
                              {formatEntryDateTimeShort(tx.entry_time, nowMs)}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={Boolean(reprintCooldownMap[tx.id])}
                                  onClick={() => void handleReprintTicket(tx)}
                                  title="Cetak Ulang Karcis (Duplikat)"
                                  aria-label={`Cetak ulang karcis ${tx.ticket_number}`}
                                  className="min-h-[36px] px-2.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#EFF6FF] hover:border-[#2563EB]/40 text-[#0F172A] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  <Printer className="w-3.5 h-3.5 shrink-0 text-[#2563EB]" />
                                  <span>Cetak Ulang</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCancellingTx(tx)}
                                  aria-label={`Batalkan karcis ${tx.ticket_number}`}
                                  className="min-h-[36px] px-2.5 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                                >
                                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                                  <span>Batalkan</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSelectExitVehicle(tx)}
                                  className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                                    isPicked
                                      ? 'bg-[#2563EB] text-white'
                                      : 'border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A]'
                                  }`}
                                >
                                  {isPicked ? 'Dipilih' : 'Proses Keluar'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Card Detail Pembayaran inline di Desktop (lg:) */}
            <div
              ref={paymentPanelFocusRef}
              tabIndex={-1}
              className="hidden lg:block p-5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] space-y-4 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25"
            >
              {renderPaymentCardBody()}
            </div>
          </div>
        </section>
      </div>

      {/* Modal / Bottom-Sheet Pembayaran untuk Mobile & Tablet (< lg) */}
      {isMobilePaymentOpen && selectedExitTx && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-[#0F172A]/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Pembayaran Kendaraan Keluar"
        >
          <div className="w-full sm:max-w-lg bg-[#FFFFFF] border-t sm:border border-[#E2E8F0] rounded-t-2xl sm:rounded-lg shadow-xl max-h-[90dvh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between sticky top-0 bg-[#FFFFFF]">
              <h3 className="font-headline text-base font-bold text-[#0F172A]">
                Konfirmasi Pembayaran Keluar
              </h3>
              <button
                type="button"
                onClick={() => setIsMobilePaymentOpen(false)}
                aria-label="Tutup panel pembayaran"
                className="p-2 rounded-lg text-[#475569] hover:bg-[#F8FAFC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4 bg-[#F8FAFC]">{renderPaymentCardBody()}</div>
          </div>
        </div>
      )}

      {cancellingTx && (
        <CancelTicketModal
          transaction={cancellingTx}
          isSubmitting={isSubmittingCancel}
          onClose={() => {
            if (!isSubmittingCancel) {
              setCancellingTx(null);
            }
          }}
          onConfirm={async (reasonCategory: CancelReasonCategory, reasonNotes: string) => {
            const targetTx = cancellingTx;
            setIsSubmittingCancel(true);
            setFeedback(null);

            const queueOfflineCancel = async (): Promise<void> => {
              const nowIso = new Date().toISOString();
              await offlineDb.sync_queue.add({
                idempotencyKey: crypto.randomUUID(),
                operation: 'CANCEL',
                payload: {
                  transaction_id: targetTx.id,
                  reason_category: reasonCategory,
                  reason_notes: reasonNotes || undefined,
                  cancelled_at: nowIso,
                },
                createdAt: nowIso,
              });
              await offlineDb.local_parked.delete(targetTx.id);
              await onQueueChanged();
              if (selectedExitTx?.id === targetTx.id) {
                setSelectedExitTx(null);
                setIsMobilePaymentOpen(false);
              }
              await loadFromOfflineCache();
              setFeedback({
                ok: true,
                text: `Karcis ${targetTx.ticket_number} (${targetTx.plate_number ?? '-'}) dibatalkan secara offline dan masuk antrean sinkronisasi.`,
              });
              setCancellingTx(null);
            };

            try {
              if (!isOnline) {
                await queueOfflineCancel();
                return;
              }
              const res = await api.parking.cancel({
                transaction_id: targetTx.id,
                reason_category: reasonCategory,
                reason_notes: reasonNotes || undefined,
              });
              await offlineDb.local_parked.delete(targetTx.id);
              if (selectedExitTx?.id === targetTx.id) {
                setSelectedExitTx(null);
                setIsMobilePaymentOpen(false);
              }
              await loadFromOfflineCache();
              const reviewLabel =
                res.audit_log.review_status === 'PENDING_REVIEW'
                  ? 'Menunggu persetujuan Pengawas.'
                  : 'Otomatis disetujui di Log Audit.';
              setFeedback({
                ok: true,
                text: `Karcis ${targetTx.ticket_number} (${targetTx.plate_number ?? '-'}) berhasil dibatalkan. ${reviewLabel}`,
              });
              setCancellingTx(null);
            } catch (err) {
              if (err instanceof ApiClientError) {
                setFeedback({ ok: false, text: err.message });
              } else {
                await queueOfflineCancel();
              }
            } finally {
              setIsSubmittingCancel(false);
            }
          }}
        />
      )}
      {isQrScannerOpen && (
        <QrScannerModal
          isOpen={isQrScannerOpen}
          onClose={() => setIsQrScannerOpen(false)}
          onDetected={handleQrDetected}
        />
      )}

      {isLostTicketOpen && (
        <LostTicketModal
          isOpen={isLostTicketOpen}
          vehicles={vehicles}
          lostTicketFine={lostTicketFine}
          activeShift={activeShift}
          isSubmitting={isSubmittingLostTicket}
          onClose={() => {
            if (!isSubmittingLostTicket) {
              setIsLostTicketOpen(false);
            }
          }}
          onSubmit={handleLostTicketSubmit}
        />
      )}

      {offlineClaimTicket !== null && (
        <OfflineClaimModal
          isOpen={offlineClaimTicket !== null}
          ticketNumber={offlineClaimTicket}
          vehicles={vehicles}
          activeShift={activeShift}
          isOnline={isOnline}
          isSubmitting={isSubmittingOfflineClaim}
          errorMessage={offlineClaimError}
          onClose={() => {
            if (!isSubmittingOfflineClaim) {
              setOfflineClaimTicket(null);
              setOfflineClaimError(null);
            }
          }}
          onSubmit={handleOfflineClaimSubmit}
        />
      )}

      {emergencyGateChannel !== null && (
        <EmergencyGateModal
          channel={emergencyGateChannel}
          activeShift={activeShift}
          isOnline={isOnline}
          onClose={() => {
            setEmergencyGateChannel(null);
            focusExitSearchInput();
          }}
          onQueueChanged={onQueueChanged}
          onCompleted={(result) => {
            setShowManualOverrideShortcut(false);
            setFeedback(result);
          }}
        />
      )}

      {isBulkCancelModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-cancel-modal-title"
        >
          <div className="w-full sm:max-w-md bg-[#FFFFFF] border-t sm:border border-[#E2E8F0] rounded-t-2xl sm:rounded-xl shadow-2xl max-h-[90dvh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2 sticky top-0 bg-[#FFFFFF]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/20 flex items-center justify-center text-[#DC2626] shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="bulk-cancel-modal-title"
                    className="font-headline text-base font-bold text-[#0F172A] truncate"
                  >
                    Bersihkan Karcis Dispenser Iseng
                  </h3>
                  <p className="text-xs text-[#475569] truncate">
                    {activeSelectedDispenserIds.length} karcis terpilih akan dibatalkan
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSubmittingBulkCancel}
                onClick={() => setIsBulkCancelModalOpen(false)}
                aria-label="Tutup dialog pembersihan karcis iseng"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleConfirmBulkCancel(e)}
              className="p-5 space-y-4"
            >
              <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 text-xs font-medium text-[#991B1B]">
                Hanya karcis Dispenser berstatus <strong>SEDANG PARKIR</strong> yang akan
                dibatalkan dan otomatis disetujui pada Log Audit sebagai{' '}
                <strong>Karcis Dispenser Iseng</strong>.
              </div>

              <div>
                <label
                  htmlFor="bulk-cancel-reason-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1.5"
                >
                  Alasan Pembersihan Massal <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  id="bulk-cancel-reason-input"
                  type="text"
                  maxLength={140}
                  value={bulkCancelReason}
                  onChange={(e) => {
                    setBulkCancelReason(e.target.value);
                    setBulkCancelError(null);
                  }}
                  placeholder="Pencetan iseng dispenser"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#DC2626]/25 focus:border-[#DC2626]"
                />
              </div>

              {bulkCancelError && (
                <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs font-medium text-[#DC2626] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{bulkCancelError}</span>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-2.5">
                <button
                  type="button"
                  disabled={isSubmittingBulkCancel}
                  onClick={() => setIsBulkCancelModalOpen(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-sm font-semibold text-[#475569] disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingBulkCancel || bulkCancelReason.trim().length < 3}
                  className="w-full sm:flex-1 min-h-[44px] px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>
                    {isSubmittingBulkCancel
                      ? 'Membersihkan...'
                      : `Bersihkan ${activeSelectedDispenserIds.length} Karcis`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
