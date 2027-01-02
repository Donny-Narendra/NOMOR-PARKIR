import type {
  DeviceOperationalMode,
  DispenserDeviceConfig,
  DispenserLaneMode,
} from '../types/domain';

export const DISPENSER_CONFIG_STORAGE_KEY = 'nomor_parkir_dispenser_config';
export const LOST_TICKET_FINE_CACHE_KEY = 'nomor_parkir_lost_ticket_fine_cache';
export const DISPENSER_CONFIG_CHANGED_EVENT = 'nomor-parkir:dispenser-config-changed';

export const MIN_COOLDOWN_SECONDS = 2;
export const MAX_COOLDOWN_SECONDS = 10;
export const DEFAULT_COOLDOWN_SECONDS = 4;

export const MIN_AUTO_GATE_COOLDOWN_SECONDS = 1;
export const MAX_AUTO_GATE_COOLDOWN_SECONDS = 15;
export const DEFAULT_AUTO_GATE_COOLDOWN_SECONDS = 3;

export const MIN_PAPER_ROLL_CAPACITY = 10;
export const MAX_PAPER_ROLL_CAPACITY = 5000;
export const DEFAULT_PAPER_ROLL_CAPACITY = 600;

export const MAX_LOST_TICKET_FINE = 10_000_000;

export const DEFAULT_DISPENSER_CONFIG: DispenserDeviceConfig = {
  deviceMode: 'STAFF',
  laneMode: 'OPTION_A_GENERAL',
  lockedVehicleTypeId: null,
  cooldownSeconds: DEFAULT_COOLDOWN_SECONDS,
  audioEnabled: true,
  darkIdleMode: true,
  paperRollCapacity: DEFAULT_PAPER_ROLL_CAPACITY,
  paperRollUsed: 0,
  autoUseBridgePrinter: true,
  autoPrintAndOpenEntry: true,
  autoOpenExitGate: true,
  backgroundEntryNotify: true,
  autoGateCooldownSeconds: DEFAULT_AUTO_GATE_COOLDOWN_SECONDS,
};

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function dispatchDispenserConfigChanged(config: DispenserDeviceConfig): void {
  try {
    const target = typeof window !== 'undefined' ? window : globalThis;
    if (
      target &&
      typeof target.dispatchEvent === 'function' &&
      typeof CustomEvent === 'function'
    ) {
      target.dispatchEvent(
        new CustomEvent<DispenserDeviceConfig>(DISPENSER_CONFIG_CHANGED_EVENT, {
          detail: config,
        })
      );
    }
  } catch {
    // Abaikan error dispatch pada runtime non-DOM
  }
}

export function clampCooldownSeconds(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_COOLDOWN_SECONDS;
  }
  return Math.min(MAX_COOLDOWN_SECONDS, Math.max(MIN_COOLDOWN_SECONDS, Math.round(value)));
}

export function clampAutoGateCooldownSeconds(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_AUTO_GATE_COOLDOWN_SECONDS;
  }
  return Math.min(
    MAX_AUTO_GATE_COOLDOWN_SECONDS,
    Math.max(MIN_AUTO_GATE_COOLDOWN_SECONDS, Math.round(value))
  );
}

export function clampPaperRollCapacity(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_PAPER_ROLL_CAPACITY;
  }
  return Math.min(
    MAX_PAPER_ROLL_CAPACITY,
    Math.max(MIN_PAPER_ROLL_CAPACITY, Math.round(value))
  );
}

function clampPaperRollUsed(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.round(value));
}

function normalizeDeviceMode(value: unknown): DeviceOperationalMode {
  if (value === 'DISPENSER' || value === 'AUTO_GATE_BRIDGE') {
    return value;
  }
  return 'STAFF';
}

function normalizeLaneMode(value: unknown): DispenserLaneMode {
  return value === 'OPTION_B_LOCKED' ? 'OPTION_B_LOCKED' : 'OPTION_A_GENERAL';
}

export function normalizeDispenserConfig(
  raw: Partial<DispenserDeviceConfig> | null | undefined
): DispenserDeviceConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DISPENSER_CONFIG };
  }

  const lockedVehicleTypeId =
    typeof raw.lockedVehicleTypeId === 'number' &&
    Number.isInteger(raw.lockedVehicleTypeId) &&
    raw.lockedVehicleTypeId > 0
      ? raw.lockedVehicleTypeId
      : null;

  return {
    deviceMode: normalizeDeviceMode(raw.deviceMode),
    laneMode: normalizeLaneMode(raw.laneMode),
    lockedVehicleTypeId,
    cooldownSeconds:
      typeof raw.cooldownSeconds === 'number'
        ? clampCooldownSeconds(raw.cooldownSeconds)
        : DEFAULT_DISPENSER_CONFIG.cooldownSeconds,
    audioEnabled:
      typeof raw.audioEnabled === 'boolean'
        ? raw.audioEnabled
        : DEFAULT_DISPENSER_CONFIG.audioEnabled,
    darkIdleMode:
      typeof raw.darkIdleMode === 'boolean'
        ? raw.darkIdleMode
        : DEFAULT_DISPENSER_CONFIG.darkIdleMode,
    paperRollCapacity:
      typeof raw.paperRollCapacity === 'number'
        ? clampPaperRollCapacity(raw.paperRollCapacity)
        : DEFAULT_DISPENSER_CONFIG.paperRollCapacity,
    paperRollUsed:
      typeof raw.paperRollUsed === 'number'
        ? clampPaperRollUsed(raw.paperRollUsed)
        : DEFAULT_DISPENSER_CONFIG.paperRollUsed,
    autoUseBridgePrinter:
      typeof raw.autoUseBridgePrinter === 'boolean'
        ? raw.autoUseBridgePrinter
        : DEFAULT_DISPENSER_CONFIG.autoUseBridgePrinter,
    autoPrintAndOpenEntry:
      typeof raw.autoPrintAndOpenEntry === 'boolean'
        ? raw.autoPrintAndOpenEntry
        : DEFAULT_DISPENSER_CONFIG.autoPrintAndOpenEntry,
    autoOpenExitGate:
      typeof raw.autoOpenExitGate === 'boolean'
        ? raw.autoOpenExitGate
        : DEFAULT_DISPENSER_CONFIG.autoOpenExitGate,
    backgroundEntryNotify:
      typeof raw.backgroundEntryNotify === 'boolean'
        ? raw.backgroundEntryNotify
        : DEFAULT_DISPENSER_CONFIG.backgroundEntryNotify,
    autoGateCooldownSeconds:
      typeof raw.autoGateCooldownSeconds === 'number'
        ? clampAutoGateCooldownSeconds(raw.autoGateCooldownSeconds)
        : DEFAULT_DISPENSER_CONFIG.autoGateCooldownSeconds,
  };
}

export function loadDispenserConfig(): DispenserDeviceConfig {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return { ...DEFAULT_DISPENSER_CONFIG };
  }

  try {
    const raw = storage.getItem(DISPENSER_CONFIG_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_DISPENSER_CONFIG };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_DISPENSER_CONFIG };
    }
    return normalizeDispenserConfig(parsed as Partial<DispenserDeviceConfig>);
  } catch {
    return { ...DEFAULT_DISPENSER_CONFIG };
  }
}

export function saveDispenserConfig(config: DispenserDeviceConfig): DispenserDeviceConfig {
  const normalized = normalizeDispenserConfig(config);
  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      storage.setItem(DISPENSER_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Abaikan kegagalan penulisan storage pada mode privat
    }
  }
  dispatchDispenserConfigChanged(normalized);
  return normalized;
}

export function incrementPaperRollUsed(delta = 1): DispenserDeviceConfig {
  const current = loadDispenserConfig();
  const safeDelta = Number.isFinite(delta) && delta > 0 ? Math.round(delta) : 0;
  return saveDispenserConfig({
    ...current,
    paperRollUsed: current.paperRollUsed + safeDelta,
  });
}

export function resetPaperRollCounter(): DispenserDeviceConfig {
  const current = loadDispenserConfig();
  return saveDispenserConfig({
    ...current,
    paperRollUsed: 0,
  });
}

export function getPaperRollRemaining(
  config: Pick<DispenserDeviceConfig, 'paperRollCapacity' | 'paperRollUsed'>
): number {
  const capacity = clampPaperRollCapacity(config.paperRollCapacity);
  const used = clampPaperRollUsed(config.paperRollUsed);
  return Math.max(0, capacity - used);
}

export function isPaperRollLow(
  config: Pick<DispenserDeviceConfig, 'paperRollCapacity' | 'paperRollUsed'>
): boolean {
  const capacity = clampPaperRollCapacity(config.paperRollCapacity);
  const remaining = getPaperRollRemaining({
    paperRollCapacity: capacity,
    paperRollUsed: config.paperRollUsed,
  });
  return remaining * 10 < capacity;
}

export function loadCachedLostTicketFine(): number {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return 0;
  }

  try {
    const raw = storage.getItem(LOST_TICKET_FINE_CACHE_KEY);
    if (!raw) {
      return 0;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_LOST_TICKET_FINE) {
      return 0;
    }
    return parsed;
  } catch {
    return 0;
  }
}

export function saveCachedLostTicketFine(fine: number): void {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return;
  }

  const normalized = Number.isFinite(fine)
    ? Math.min(MAX_LOST_TICKET_FINE, Math.max(0, Math.trunc(fine)))
    : 0;
  try {
    storage.setItem(LOST_TICKET_FINE_CACHE_KEY, String(normalized));
  } catch {
    // Abaikan kegagalan penulisan storage
  }
}
