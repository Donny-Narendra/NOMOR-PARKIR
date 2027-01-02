import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampAutoGateCooldownSeconds,
  clampCooldownSeconds,
  clampPaperRollCapacity,
  DEFAULT_DISPENSER_CONFIG,
  DISPENSER_CONFIG_CHANGED_EVENT,
  DISPENSER_CONFIG_STORAGE_KEY,
  getPaperRollRemaining,
  incrementPaperRollUsed,
  isPaperRollLow,
  loadCachedLostTicketFine,
  loadDispenserConfig,
  LOST_TICKET_FINE_CACHE_KEY,
  resetPaperRollCounter,
  saveCachedLostTicketFine,
  saveDispenserConfig,
} from '../src/utils/dispenserConfig';
import {
  DAILY_SEQ_STORAGE_KEY,
  getNextDailyTicketNumber,
  peekNextDailyTicketNumber,
  setDevicePrefix,
} from '../src/utils/devicePrefix';
import type { DispenserDeviceConfig } from '../src/types/domain';

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  key(index: number): string | null {
    const keys = Array.from(this.store.keys());
    return keys[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

function withMockStorage(run: (storage: MemoryStorage) => void): void {
  const storage = new MemoryStorage();
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: storage,
  });

  try {
    run(storage);
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'localStorage');
    }
  }
}

test('DEFAULT_DISPENSER_CONFIG and loadDispenserConfig fallback values match specification', () => {
  assert.deepEqual(DEFAULT_DISPENSER_CONFIG, {
    deviceMode: 'STAFF',
    laneMode: 'OPTION_A_GENERAL',
    lockedVehicleTypeId: null,
    cooldownSeconds: 4,
    audioEnabled: true,
    darkIdleMode: true,
    paperRollCapacity: 600,
    paperRollUsed: 0,
    autoUseBridgePrinter: true,
    autoPrintAndOpenEntry: true,
    autoOpenExitGate: true,
    backgroundEntryNotify: true,
    autoGateCooldownSeconds: 3,
  });

  withMockStorage((storage) => {
    assert.deepEqual(loadDispenserConfig(), DEFAULT_DISPENSER_CONFIG);

    storage.setItem(DISPENSER_CONFIG_STORAGE_KEY, '{corrupted-json');
    assert.deepEqual(loadDispenserConfig(), DEFAULT_DISPENSER_CONFIG);

    storage.setItem(DISPENSER_CONFIG_STORAGE_KEY, 'null');
    assert.deepEqual(loadDispenserConfig(), DEFAULT_DISPENSER_CONFIG);
  });
});

test('clampCooldownSeconds and clampPaperRollCapacity enforce bounds and safe fallbacks', () => {
  assert.equal(clampCooldownSeconds(0), 2);
  assert.equal(clampCooldownSeconds(-5), 2);
  assert.equal(clampCooldownSeconds(15), 10);
  assert.equal(clampCooldownSeconds(5), 5);
  assert.equal(clampCooldownSeconds(Number.NaN), 4);

  assert.equal(clampPaperRollCapacity(1), 10);
  assert.equal(clampPaperRollCapacity(10), 10);
  assert.equal(clampPaperRollCapacity(800), 800);
  assert.equal(clampPaperRollCapacity(9999), 5000);
  assert.equal(clampPaperRollCapacity(Number.POSITIVE_INFINITY), 600);
});

test('saveDispenserConfig normalizes values, persists to localStorage, and emits CustomEvent', () => {
  withMockStorage((storage) => {
    const eventTarget = new EventTarget();
    let emittedDetail: DispenserDeviceConfig | null = null;
    const listener = (event: Event): void => {
      if (event instanceof CustomEvent) {
        emittedDetail = event.detail as DispenserDeviceConfig;
      }
    };
    eventTarget.addEventListener(DISPENSER_CONFIG_CHANGED_EVENT, listener);

    const originalDispatchDesc = Object.getOwnPropertyDescriptor(globalThis, 'dispatchEvent');
    Object.defineProperty(globalThis, 'dispatchEvent', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: (event: Event) => eventTarget.dispatchEvent(event),
    });

    try {
      const saved = saveDispenserConfig({
        deviceMode: 'DISPENSER',
        laneMode: 'OPTION_B_LOCKED',
        lockedVehicleTypeId: 3,
        cooldownSeconds: 99,
        audioEnabled: false,
        darkIdleMode: false,
        paperRollCapacity: 5,
        paperRollUsed: -12,
        autoUseBridgePrinter: true,
        autoPrintAndOpenEntry: true,
        autoOpenExitGate: true,
        backgroundEntryNotify: true,
        autoGateCooldownSeconds: 3,
      });

      assert.deepEqual(saved, {
        deviceMode: 'DISPENSER',
        laneMode: 'OPTION_B_LOCKED',
        lockedVehicleTypeId: 3,
        cooldownSeconds: 10,
        audioEnabled: false,
        darkIdleMode: false,
        paperRollCapacity: 10,
        paperRollUsed: 0,
        autoUseBridgePrinter: true,
        autoPrintAndOpenEntry: true,
        autoOpenExitGate: true,
        backgroundEntryNotify: true,
        autoGateCooldownSeconds: 3,
      });

      const persistedRaw = storage.getItem(DISPENSER_CONFIG_STORAGE_KEY);
      assert.ok(persistedRaw !== null);
      assert.deepEqual(loadDispenserConfig(), saved);
      assert.deepEqual(emittedDetail, saved);
    } finally {
      eventTarget.removeEventListener(DISPENSER_CONFIG_CHANGED_EVENT, listener);
      if (originalDispatchDesc) {
        Object.defineProperty(globalThis, 'dispatchEvent', originalDispatchDesc);
      } else {
        Reflect.deleteProperty(globalThis, 'dispatchEvent');
      }
    }
  });
});

test('paper roll counter helpers track remaining tickets, 10% threshold, and reset cleanly', () => {
  assert.equal(getPaperRollRemaining({ paperRollCapacity: 600, paperRollUsed: 540 }), 60);
  assert.equal(isPaperRollLow({ paperRollCapacity: 600, paperRollUsed: 540 }), false);

  assert.equal(getPaperRollRemaining({ paperRollCapacity: 600, paperRollUsed: 541 }), 59);
  assert.equal(isPaperRollLow({ paperRollCapacity: 600, paperRollUsed: 541 }), true);

  assert.equal(getPaperRollRemaining({ paperRollCapacity: 600, paperRollUsed: 700 }), 0);
  assert.equal(isPaperRollLow({ paperRollCapacity: 600, paperRollUsed: 700 }), true);

  withMockStorage(() => {
    saveDispenserConfig({
      ...DEFAULT_DISPENSER_CONFIG,
      deviceMode: 'DISPENSER',
      paperRollCapacity: 600,
      paperRollUsed: 539,
    });

    const afterOne = incrementPaperRollUsed();
    assert.equal(afterOne.paperRollUsed, 540);
    assert.equal(getPaperRollRemaining(afterOne), 60);
    assert.equal(isPaperRollLow(afterOne), false);

    const afterTwo = incrementPaperRollUsed(1);
    assert.equal(afterTwo.paperRollUsed, 541);
    assert.equal(getPaperRollRemaining(afterTwo), 59);
    assert.equal(isPaperRollLow(afterTwo), true);

    const afterReset = resetPaperRollCounter();
    assert.equal(afterReset.paperRollUsed, 0);
    assert.equal(afterReset.deviceMode, 'DISPENSER');
    assert.equal(getPaperRollRemaining(afterReset), 600);
    assert.equal(isPaperRollLow(afterReset), false);
  });
});

test('lost ticket fine cache stores and safely parses integer fine amounts', () => {
  withMockStorage((storage) => {
    assert.equal(loadCachedLostTicketFine(), 0);

    saveCachedLostTicketFine(50000);
    assert.equal(storage.getItem(LOST_TICKET_FINE_CACHE_KEY), '50000');
    assert.equal(loadCachedLostTicketFine(), 50000);

    saveCachedLostTicketFine(-100);
    assert.equal(loadCachedLostTicketFine(), 0);

    storage.setItem(LOST_TICKET_FINE_CACHE_KEY, 'not-a-number');
    assert.equal(loadCachedLostTicketFine(), 0);
  });
});

test('AUTO_GATE_BRIDGE mode, Mode 3 defaults, and autoGateCooldownSeconds clamping (1-15, default 3)', () => {
  assert.equal(clampAutoGateCooldownSeconds(0), 1);
  assert.equal(clampAutoGateCooldownSeconds(-10), 1);
  assert.equal(clampAutoGateCooldownSeconds(1), 1);
  assert.equal(clampAutoGateCooldownSeconds(7), 7);
  assert.equal(clampAutoGateCooldownSeconds(15), 15);
  assert.equal(clampAutoGateCooldownSeconds(99), 15);
  assert.equal(clampAutoGateCooldownSeconds(Number.NaN), 3);

  withMockStorage((storage) => {
    storage.setItem(
      DISPENSER_CONFIG_STORAGE_KEY,
      JSON.stringify({
        deviceMode: 'AUTO_GATE_BRIDGE',
      })
    );

    const loaded = loadDispenserConfig();
    assert.equal(loaded.deviceMode, 'AUTO_GATE_BRIDGE');
    assert.equal(loaded.cooldownSeconds, 4);
    assert.equal(loaded.autoUseBridgePrinter, true);
    assert.equal(loaded.autoPrintAndOpenEntry, true);
    assert.equal(loaded.autoOpenExitGate, true);
    assert.equal(loaded.backgroundEntryNotify, true);
    assert.equal(loaded.autoGateCooldownSeconds, 3);

    const clamped = saveDispenserConfig({
      ...loaded,
      autoUseBridgePrinter: false,
      autoOpenExitGate: false,
      autoGateCooldownSeconds: 42,
    });
    assert.equal(clamped.autoUseBridgePrinter, false);
    assert.equal(clamped.autoOpenExitGate, false);
    assert.equal(clamped.autoGateCooldownSeconds, 15);
  });
});

test('peekNextDailyTicketNumber does not consume or persist daily sequence counter', () => {
  withMockStorage((storage) => {
    setDevicePrefix('23');
    const fixedDate = new Date('2027-01-02T10:00:00+07:00');

    assert.equal(storage.getItem(DAILY_SEQ_STORAGE_KEY), null);
    assert.equal(peekNextDailyTicketNumber(fixedDate), '230001');
    assert.equal(peekNextDailyTicketNumber(fixedDate), '230001');
    assert.equal(storage.getItem(DAILY_SEQ_STORAGE_KEY), null);

    assert.equal(getNextDailyTicketNumber(fixedDate), '230001');
    assert.equal(peekNextDailyTicketNumber(fixedDate), '230002');
    assert.equal(peekNextDailyTicketNumber(fixedDate), '230002');
    assert.equal(getNextDailyTicketNumber(fixedDate), '230002');
  });
});
