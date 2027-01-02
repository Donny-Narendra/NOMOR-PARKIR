export const DEVICE_PREFIX_STORAGE_KEY = 'nomor_parkir_device_prefix';
export const DAILY_SEQ_STORAGE_KEY = 'nomor_parkir_daily_ticket_seq';
export const DEVICE_PREFIX_REGEX = /^[1-9][1-9]$/;
export const TICKET_NUMBER_6DIGIT_REGEX = /^[1-9][1-9][0-9]{4}$/;

interface DailySequenceState {
  date: string;
  seq: number;
}

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function isValidDevicePrefix(value: string): boolean {
  return DEVICE_PREFIX_REGEX.test(value.trim());
}

/**
 * Menghasilkan 2 digit angka acak di mana masing-masing digit bernilai 1–9 (11–99 tanpa angka 0, 81 kombinasi).
 */
export function generateRandomDevicePrefix(): string {
  const tens = Math.floor(Math.random() * 9) + 1;
  const ones = Math.floor(Math.random() * 9) + 1;
  return `${tens}${ones}`;
}

export function getOrCreateDevicePrefix(): string {
  const storage = getStorage();
  const existing = storage?.getItem(DEVICE_PREFIX_STORAGE_KEY)?.trim() ?? '';
  if (isValidDevicePrefix(existing)) {
    return existing;
  }

  const generated = generateRandomDevicePrefix();
  storage?.setItem(DEVICE_PREFIX_STORAGE_KEY, generated);
  return generated;
}

export function setDevicePrefix(value: string): string {
  const normalized = value.trim();
  if (!isValidDevicePrefix(normalized)) {
    throw new Error('Kode prefix perangkat harus 2 angka (11–99, tanpa angka 0).');
  }
  getStorage()?.setItem(DEVICE_PREFIX_STORAGE_KEY, normalized);
  return normalized;
}

export function formatLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function readDailySequenceState(): DailySequenceState | null {
  const raw = getStorage()?.getItem(DAILY_SEQ_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DailySequenceState>;
    if (
      typeof parsed.date === 'string' &&
      typeof parsed.seq === 'number' &&
      Number.isFinite(parsed.seq) &&
      parsed.seq >= 0
    ) {
      return { date: parsed.date, seq: Math.trunc(parsed.seq) };
    }
  } catch {
    // Ignore malformed state
  }
  return null;
}

export function peekNextDailyTicketNumber(now: Date = new Date()): string {
  const todayKey = formatLocalDateKey(now);
  const current = readDailySequenceState();
  const baseSeq = current && current.date === todayKey ? current.seq : 0;
  const nextSeq = Math.min(9999, baseSeq + 1);
  const prefix = getOrCreateDevicePrefix();
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

export function getNextDailyTicketNumber(now: Date = new Date()): string {
  const todayKey = formatLocalDateKey(now);
  const current = readDailySequenceState();
  const baseSeq = current && current.date === todayKey ? current.seq : 0;
  const nextSeq = Math.min(9999, baseSeq + 1);

  getStorage()?.setItem(
    DAILY_SEQ_STORAGE_KEY,
    JSON.stringify({ date: todayKey, seq: nextSeq } satisfies DailySequenceState)
  );

  const prefix = getOrCreateDevicePrefix();
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

export function syncLocalDailySequence(ticketNumber: string, now: Date = new Date()): void {
  const normalized = ticketNumber.trim();
  if (!TICKET_NUMBER_6DIGIT_REGEX.test(normalized)) {
    return;
  }

  const devicePrefix = getOrCreateDevicePrefix();
  if (!normalized.startsWith(devicePrefix)) {
    return;
  }

  const seqPart = Number.parseInt(normalized.slice(2), 10);
  if (!Number.isFinite(seqPart) || seqPart <= 0) {
    return;
  }

  const todayKey = formatLocalDateKey(now);
  const current = readDailySequenceState();
  const currentSeq = current && current.date === todayKey ? current.seq : 0;
  const nextSeq = Math.max(currentSeq, Math.min(9999, seqPart));

  getStorage()?.setItem(
    DAILY_SEQ_STORAGE_KEY,
    JSON.stringify({ date: todayKey, seq: nextSeq } satisfies DailySequenceState)
  );
}
