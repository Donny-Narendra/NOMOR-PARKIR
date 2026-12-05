import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAILY_SEQ_STORAGE_KEY,
  DEVICE_PREFIX_STORAGE_KEY,
  generateRandomDevicePrefix,
  getNextDailyTicketNumber,
  getOrCreateDevicePrefix,
  isValidDevicePrefix,
  setDevicePrefix,
  syncLocalDailySequence,
  TICKET_NUMBER_6DIGIT_REGEX,
} from '../src/utils/devicePrefix';

function installMockLocalStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length(): number {
      return store.size;
    },
    clear(): void {
      store.clear();
    },
    getItem(key: string): string | null {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number): string | null {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
  };

  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });

  return store;
}

test('isValidDevicePrefix accepts 11-99 without 0 and rejects invalid values', () => {
  for (const valid of ['11', '19', '21', '55', '91', '99']) {
    assert.equal(isValidDevicePrefix(valid), true, `Expected ${valid} to be valid`);
  }
  for (const invalid of ['', '0', '00', '01', '10', '20', '90', '100', '1', 'PK', '1a', '-1']) {
    assert.equal(isValidDevicePrefix(invalid), false, `Expected ${invalid} to be invalid`);
  }
});

test('generateRandomDevicePrefix always produces 2 digits in 1-9 without 0', () => {
  for (let i = 0; i < 500; i += 1) {
    const prefix = generateRandomDevicePrefix();
    assert.match(prefix, /^[1-9][1-9]$/);
    assert.equal(prefix.includes('0'), false);
  }
});

test('getOrCreateDevicePrefix persists in localStorage and setDevicePrefix updates it', () => {
  const store = installMockLocalStorage();

  const first = getOrCreateDevicePrefix();
  assert.match(first, /^[1-9][1-9]$/);
  assert.equal(store.get(DEVICE_PREFIX_STORAGE_KEY), first);

  const second = getOrCreateDevicePrefix();
  assert.equal(second, first);

  const updated = setDevicePrefix('24');
  assert.equal(updated, '24');
  assert.equal(getOrCreateDevicePrefix(), '24');

  assert.throws(() => setDevicePrefix('20'));
  assert.throws(() => setDevicePrefix('PK'));
});

test('getNextDailyTicketNumber generates 6-digit pure numeric tickets and resets on date change', () => {
  const store = installMockLocalStorage();
  setDevicePrefix('12');

  const day1 = new Date('2026-12-05T09:00:00');
  const t1 = getNextDailyTicketNumber(day1);
  const t2 = getNextDailyTicketNumber(day1);

  assert.equal(t1, '120001');
  assert.equal(t2, '120002');
  assert.match(t1, TICKET_NUMBER_6DIGIT_REGEX);
  assert.equal(t1.includes('PK'), false);
  assert.equal(t1.includes('-'), false);

  syncLocalDailySequence('120015', day1);
  const t3 = getNextDailyTicketNumber(day1);
  assert.equal(t3, '120016');

  // Next day must reset sequence to 0001
  const day2 = new Date('2026-12-06T07:00:00');
  const t4 = getNextDailyTicketNumber(day2);
  assert.equal(t4, '120001');
  assert.ok(store.get(DAILY_SEQ_STORAGE_KEY)?.includes('2026-12-06'));
});
