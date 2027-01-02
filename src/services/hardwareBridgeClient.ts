import type {
  HardwareBridgeEntryEvent,
  HardwareBridgePrintPayload,
  HardwareBridgeStatus,
} from '../types/domain';
import { uint8ArrayToBase64 } from '../utils/rawbtPrinter';

export const BRIDGE_URL_STORAGE_KEY = 'nomor_parkir_bridge_url';
export const PRINTER_CONFIG_STORAGE_KEY = 'nomor_parkir_printer_config';
export const DISPENSER_CONFIG_STORAGE_KEY = 'nomor_parkir_dispenser_config';
export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:3001';

export const RECONNECT_INTERVAL_MS = 3000;
export const PRINT_TIMEOUT_MS = 6000;
export const GATE_TIMEOUT_MS = 4000;
const ENTRY_DEDUP_WINDOW_MS = 300;

export const PARKED_LIST_CHANGED_EVENT = 'nomor-parkir:parked-list-changed';

export type BridgeConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface BridgePrintMeta {
  ticket_number?: string;
  site_name?: string;
  entry_time?: string;
  vehicle_name?: string;
  rate_text?: string;
  lost_ticket_fine?: number;
}

export interface BridgePrintResult {
  ok: boolean;
  status: number;
  printed: boolean;
  gateOpened: boolean;
  message: string;
}

export interface BridgeGateResult {
  ok: boolean;
  message: string;
}

export interface BridgeLiveSummary {
  wsState: BridgeConnectionState;
  wsConnected: boolean;
  arduinoConnected: boolean;
  arduinoPort: string | null;
  printerMode: string | null;
  activePrinterName: string | null;
  status: HardwareBridgeStatus | null;
}

type StatusListener = (
  state: BridgeConnectionState,
  status: HardwareBridgeStatus | null
) => void;
type EntryPressedListener = (event: HardwareBridgeEntryEvent) => void;

let activeSocket: WebSocket | null = null;
let reconnectTimer: number | null = null;
let connectionState: BridgeConnectionState = 'disconnected';
let lastStatus: HardwareBridgeStatus | null = null;
let lifecycleBound = false;
let shouldStayConnected = false;

let lastEntryTimestamp = '';
let lastEntryDispatchedAtMs = 0;

const statusListeners = new Set<StatusListener>();
const entryPressedListeners = new Set<EntryPressedListener>();

function normalizeBridgeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage ?? null;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function formatTimeoutMessage(timeoutMs: number): string {
  const seconds = Math.round(timeoutMs / 1000);
  return `Permintaan ke Local Hardware Bridge timeout setelah ${seconds} detik.`;
}

function mapMetaToPrintPayload(
  bytes: Uint8Array,
  meta: BridgePrintMeta
): HardwareBridgePrintPayload {
  return {
    ticketNumber: meta.ticket_number,
    siteName: meta.site_name,
    entryTime: meta.entry_time,
    vehicleName: meta.vehicle_name,
    rateText: meta.rate_text,
    lostTicketFine: meta.lost_ticket_fine,
    rawEscPosBase64: uint8ArrayToBase64(bytes),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && window.nomorParkirDesktop?.isDesktop === true;
}

export function getHardwareBridgeBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const desktopUrl = window.nomorParkirDesktop?.bridgeUrl;
    if (typeof desktopUrl === 'string') {
      const normalizedDesktop = normalizeBridgeHttpUrl(desktopUrl);
      if (normalizedDesktop) {
        return normalizedDesktop;
      }
    }
  }

  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      const saved = storage.getItem(BRIDGE_URL_STORAGE_KEY);
      if (saved) {
        const normalizedSaved = normalizeBridgeHttpUrl(saved);
        if (normalizedSaved) {
          return normalizedSaved;
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }

  return DEFAULT_BRIDGE_URL;
}

export function setHardwareBridgeBaseUrl(rawUrl: string): string {
  const normalized = normalizeBridgeHttpUrl(rawUrl);
  if (!normalized) {
    throw new Error('URL Local Hardware Bridge harus diawali http:// atau https:// yang valid.');
  }

  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      storage.setItem(BRIDGE_URL_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage write errors
    }
  }

  if (shouldStayConnected) {
    reconnectBridge();
  }

  return normalized;
}

export function getHardwareBridgeWsUrl(): string {
  const base = getHardwareBridgeBaseUrl();
  if (base.startsWith('https://')) {
    return `wss://${base.slice('https://'.length)}`;
  }
  if (base.startsWith('http://')) {
    return `ws://${base.slice('http://'.length)}`;
  }
  return 'ws://127.0.0.1:3001';
}

export function shouldAutoConnectBridge(): boolean {
  if (isDesktopApp()) {
    return true;
  }

  const storage = getSafeLocalStorage();
  if (!storage) {
    return false;
  }

  try {
    const rawPrinter = storage.getItem(PRINTER_CONFIG_STORAGE_KEY);
    if (rawPrinter) {
      const parsedPrinter = JSON.parse(rawPrinter) as { mode?: unknown };
      if (
        parsedPrinter.mode === 'HARDWARE_BRIDGE' ||
        parsedPrinter.mode === 'local_bridge'
      ) {
        return true;
      }
    }
  } catch {
    // Ignore malformed printer config
  }

  try {
    const rawDispenser = storage.getItem(DISPENSER_CONFIG_STORAGE_KEY);
    if (rawDispenser) {
      const parsedDispenser = JSON.parse(rawDispenser) as { deviceMode?: unknown };
      if (parsedDispenser.deviceMode === 'AUTO_GATE_BRIDGE') {
        return true;
      }
    }
  } catch {
    // Ignore malformed dispenser config
  }

  return false;
}

export function getBridgeConnectionState(): {
  state: BridgeConnectionState;
  status: HardwareBridgeStatus | null;
} {
  return {
    state: connectionState,
    status: lastStatus,
  };
}

export function getBridgeLiveSummary(): BridgeLiveSummary {
  const printer = lastStatus?.printer ?? null;
  const activePrinterName = printer
    ? printer.mode.toLowerCase() === 'usb'
      ? printer.usbPrinterName || printer.target || null
      : printer.target || printer.usbPrinterName || null
    : null;

  return {
    wsState: connectionState,
    wsConnected: connectionState === 'connected',
    arduinoConnected: Boolean(lastStatus?.arduino?.connected),
    arduinoPort: lastStatus?.arduino?.activePort ?? null,
    printerMode: printer?.mode ?? null,
    activePrinterName,
    status: lastStatus,
  };
}

function notifyStatusListeners(): void {
  for (const listener of statusListeners) {
    try {
      listener(connectionState, lastStatus);
    } catch {
      // Keep singleton resilient
    }
  }
}

function clearReconnectTimer(): void {
  if (reconnectTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function detachSocket(socket: WebSocket | null): void {
  if (!socket) {
    return;
  }
  socket.onopen = null;
  socket.onmessage = null;
  socket.onclose = null;
  socket.onerror = null;
  try {
    if (
      socket.readyState === WebSocket.OPEN ||
      socket.readyState === WebSocket.CONNECTING
    ) {
      socket.close();
    }
  } catch {
    // Ignore close errors
  }
}

function scheduleReconnect(): void {
  if (!shouldStayConnected || typeof window === 'undefined') {
    return;
  }
  if (reconnectTimer !== null) {
    return;
  }

  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    if (shouldStayConnected) {
      connectWebSocket();
    }
  }, RECONNECT_INTERVAL_MS);
}

function handleRecoverySignal(): void {
  if (!shouldStayConnected) {
    return;
  }
  if (
    activeSocket &&
    (activeSocket.readyState === WebSocket.OPEN ||
      activeSocket.readyState === WebSocket.CONNECTING)
  ) {
    void fetchBridgeStatus().then((status) => {
      if (status) {
        lastStatus = status;
        notifyStatusListeners();
      }
    });
    return;
  }

  clearReconnectTimer();
  connectWebSocket();
}

function bindLifecycleListenersOnce(): void {
  if (lifecycleBound || typeof window === 'undefined') {
    return;
  }
  lifecycleBound = true;

  window.addEventListener('focus', handleRecoverySignal);
  window.addEventListener('online', handleRecoverySignal);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleRecoverySignal();
      }
    });
  }
}

function dispatchEntryPressed(timestamp: string): void {
  const now = Date.now();
  if (
    (timestamp && timestamp === lastEntryTimestamp) ||
    now - lastEntryDispatchedAtMs < ENTRY_DEDUP_WINDOW_MS
  ) {
    return;
  }
  lastEntryTimestamp = timestamp;
  lastEntryDispatchedAtMs = now;

  const event: HardwareBridgeEntryEvent = {
    type: 'ENTRY_PRESSED',
    timestamp: timestamp || new Date(now).toISOString(),
  };

  for (const listener of entryPressedListeners) {
    try {
      listener(event);
    } catch {
      // Never break sibling subscribers
    }
  }
}

function connectWebSocket(): void {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
    return;
  }
  if (
    activeSocket &&
    (activeSocket.readyState === WebSocket.OPEN ||
      activeSocket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  clearReconnectTimer();
  bindLifecycleListenersOnce();

  connectionState = 'connecting';
  notifyStatusListeners();

  let socket: WebSocket;
  try {
    socket = new WebSocket(getHardwareBridgeWsUrl());
  } catch {
    connectionState = 'disconnected';
    notifyStatusListeners();
    scheduleReconnect();
    return;
  }

  activeSocket = socket;

  socket.onopen = () => {
    if (activeSocket !== socket) {
      detachSocket(socket);
      return;
    }
    connectionState = 'connected';
    notifyStatusListeners();
    void fetchBridgeStatus().then((status) => {
      if (status) {
        lastStatus = status;
        notifyStatusListeners();
      }
    });
  };

  socket.onmessage = (event: MessageEvent<unknown>) => {
    if (activeSocket !== socket) {
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object') {
      return;
    }

    const msg = parsed as {
      type?: unknown;
      data?: unknown;
      timestamp?: unknown;
    };

    if (msg.type === 'STATUS' && msg.data && typeof msg.data === 'object') {
      lastStatus = msg.data as HardwareBridgeStatus;
      notifyStatusListeners();
      return;
    }

    if (msg.type === 'ENTRY_PRESSED') {
      const ts =
        typeof msg.timestamp === 'string' && msg.timestamp.trim().length > 0
          ? msg.timestamp.trim()
          : new Date().toISOString();
      dispatchEntryPressed(ts);
    }
  };

  socket.onerror = () => {
    // onclose will handle state update & reconnect scheduling cleanly
  };

  socket.onclose = () => {
    if (activeSocket !== socket) {
      return;
    }
    detachSocket(socket);
    activeSocket = null;
    connectionState = 'disconnected';
    notifyStatusListeners();
    scheduleReconnect();
  };
}

export function ensureBridgeConnected(): void {
  shouldStayConnected = true;
  connectWebSocket();
}

export function disconnectBridge(): void {
  shouldStayConnected = false;
  clearReconnectTimer();
  detachSocket(activeSocket);
  activeSocket = null;
  connectionState = 'disconnected';
  notifyStatusListeners();
}

export function reconnectBridge(): void {
  shouldStayConnected = true;
  clearReconnectTimer();
  detachSocket(activeSocket);
  activeSocket = null;
  connectionState = 'disconnected';
  notifyStatusListeners();
  connectWebSocket();
}

export function subscribeBridgeStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  listener(connectionState, lastStatus);
  return () => {
    statusListeners.delete(listener);
  };
}

export function subscribeEntryPressed(listener: EntryPressedListener): () => void {
  entryPressedListeners.add(listener);
  if (shouldAutoConnectBridge()) {
    ensureBridgeConnected();
  }
  return () => {
    entryPressedListeners.delete(listener);
  };
}

export async function fetchBridgeStatus(): Promise<HardwareBridgeStatus | null> {
  try {
    const res = await fetchWithTimeout(
      `${getHardwareBridgeBaseUrl()}/api/status`,
      {
        method: 'GET',
        cache: 'no-store',
      },
      GATE_TIMEOUT_MS
    );
    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as HardwareBridgeStatus;
    if (json && json.ok) {
      lastStatus = json;
      return json;
    }
    return null;
  } catch {
    return null;
  }
}

export async function printAndOpenEntry(
  ticketPayload: HardwareBridgePrintPayload
): Promise<BridgePrintResult> {
  try {
    const res = await fetchWithTimeout(
      `${getHardwareBridgeBaseUrl()}/api/entry/print-and-open`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ticketPayload),
      },
      PRINT_TIMEOUT_MS
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      printed?: boolean;
      gateOpened?: boolean;
      error?: string;
    };

    if (res.status === 502) {
      return {
        ok: false,
        status: 502,
        printed: false,
        gateOpened: false,
        message:
          data.error ||
          'Gagal cetak di printer thermal — portal masuk TETAP TERTUTUP (fail-safe).',
      };
    }

    if (res.status === 503) {
      return {
        ok: false,
        status: 503,
        printed: Boolean(data.printed),
        gateOpened: Boolean(data.gateOpened),
        message:
          data.error ||
          'Karcis tercetak, namun Arduino gagal membuka portal masuk (HTTP 503).',
      };
    }

    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        status: res.status,
        printed: Boolean(data.printed),
        gateOpened: Boolean(data.gateOpened),
        message:
          data.error ||
          `Respons bridge HTTP ${res.status}${data.printed ? ' (karcis tercetak, cek koneksi Arduino)' : ''}.`,
      };
    }

    return {
      ok: true,
      status: res.status,
      printed: data.printed ?? true,
      gateOpened: Boolean(data.gateOpened),
      message: ticketPayload.ticketNumber
        ? `Karcis ${ticketPayload.ticketNumber} dicetak & portal masuk dibuka.`
        : 'Karcis dicetak & portal masuk dibuka.',
    };
  } catch (err) {
    if (isAbortError(err)) {
      return {
        ok: false,
        status: 0,
        printed: false,
        gateOpened: false,
        message: formatTimeoutMessage(PRINT_TIMEOUT_MS),
      };
    }
    const reason = err instanceof Error ? err.message : 'Bridge tidak dapat dijangkau.';
    return {
      ok: false,
      status: 0,
      printed: false,
      gateOpened: false,
      message: `Gagal menghubungi Local Hardware Bridge (${reason}).`,
    };
  }
}

export async function printTicketOnly(
  ticketPayload: HardwareBridgePrintPayload
): Promise<BridgePrintResult> {
  try {
    const res = await fetchWithTimeout(
      `${getHardwareBridgeBaseUrl()}/api/printer/print`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ticketPayload),
      },
      PRINT_TIMEOUT_MS
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      printed?: boolean;
      error?: string;
    };

    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        status: res.status,
        printed: false,
        gateOpened: false,
        message:
          data.error ||
          `Local Hardware Bridge gagal mencetak (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      status: res.status,
      printed: data.printed ?? true,
      gateOpened: false,
      message: ticketPayload.ticketNumber
        ? `Karcis ${ticketPayload.ticketNumber} dicetak via Local Hardware Bridge.`
        : 'Struk berhasil dikirim ke Local Hardware Bridge.',
    };
  } catch (err) {
    if (isAbortError(err)) {
      return {
        ok: false,
        status: 0,
        printed: false,
        gateOpened: false,
        message: formatTimeoutMessage(PRINT_TIMEOUT_MS),
      };
    }
    const reason = err instanceof Error ? err.message : 'Bridge tidak dapat dijangkau.';
    return {
      ok: false,
      status: 0,
      printed: false,
      gateOpened: false,
      message: `Gagal menghubungi Local Hardware Bridge (${reason}).`,
    };
  }
}

export async function openEntryGate(): Promise<BridgeGateResult> {
  try {
    const res = await fetchWithTimeout(
      `${getHardwareBridgeBaseUrl()}/api/gate/open-entry`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      },
      GATE_TIMEOUT_MS
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        message: data.error || `Gagal membuka portal masuk (HTTP ${res.status}).`,
      };
    }
    return { ok: true, message: 'Portal masuk (CH1) dibuka.' };
  } catch (err) {
    if (isAbortError(err)) {
      return { ok: false, message: formatTimeoutMessage(GATE_TIMEOUT_MS) };
    }
    const reason = err instanceof Error ? err.message : 'Bridge tidak dapat dijangkau.';
    return { ok: false, message: `Gagal membuka portal masuk (${reason}).` };
  }
}

export async function openExitGate(): Promise<BridgeGateResult> {
  try {
    const res = await fetchWithTimeout(
      `${getHardwareBridgeBaseUrl()}/api/gate/open-exit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      },
      GATE_TIMEOUT_MS
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        message: data.error || `Gagal membuka portal keluar (HTTP ${res.status}).`,
      };
    }
    return { ok: true, message: 'Portal keluar (CH2) dibuka.' };
  } catch (err) {
    if (isAbortError(err)) {
      return { ok: false, message: formatTimeoutMessage(GATE_TIMEOUT_MS) };
    }
    const reason = err instanceof Error ? err.message : 'Bridge tidak dapat dijangkau.';
    return { ok: false, message: `Gagal membuka portal keluar (${reason}).` };
  }
}

export async function testBridgePrint(
  overrides: Partial<HardwareBridgePrintPayload> = {}
): Promise<BridgePrintResult> {
  const payload: HardwareBridgePrintPayload = {
    ticketNumber: '119999',
    ...overrides,
  };

  try {
    const res = await fetchWithTimeout(
      `${getHardwareBridgeBaseUrl()}/api/printer/test`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      PRINT_TIMEOUT_MS
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      ticket_number?: string;
      error?: string;
    };

    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        status: res.status,
        printed: false,
        gateOpened: false,
        message:
          data.error ||
          `Uji cetak Local Hardware Bridge gagal (HTTP ${res.status}).`,
      };
    }

    const printedTicket = data.ticket_number || payload.ticketNumber || '119999';
    return {
      ok: true,
      status: res.status,
      printed: true,
      gateOpened: false,
      message: `Uji cetak karcis ${printedTicket} berhasil dikirim ke Local Hardware Bridge.`,
    };
  } catch (err) {
    if (isAbortError(err)) {
      return {
        ok: false,
        status: 0,
        printed: false,
        gateOpened: false,
        message: formatTimeoutMessage(PRINT_TIMEOUT_MS),
      };
    }
    const reason = err instanceof Error ? err.message : 'Bridge tidak dapat dijangkau.';
    return {
      ok: false,
      status: 0,
      printed: false,
      gateOpened: false,
      message: `Gagal menjalankan uji cetak Bridge (${reason}).`,
    };
  }
}

// --- Compatibility Wrappers ---
export async function printRawEscPosViaBridge(
  bytes: Uint8Array,
  meta: BridgePrintMeta = {}
): Promise<BridgePrintResult> {
  return printTicketOnly(mapMetaToPrintPayload(bytes, meta));
}

export async function printAndOpenEntryViaBridge(
  bytes: Uint8Array,
  meta: BridgePrintMeta = {}
): Promise<BridgePrintResult> {
  return printAndOpenEntry(mapMetaToPrintPayload(bytes, meta));
}

export async function openEntryGateViaBridge(): Promise<BridgeGateResult> {
  return openEntryGate();
}

export async function openExitGateViaBridge(): Promise<BridgeGateResult> {
  return openExitGate();
}
