import type {
  HardwareBridgeEntryEvent,
  HardwareBridgeStatus,
} from '../types/domain';
import { uint8ArrayToBase64 } from '../utils/rawbtPrinter';

const BRIDGE_URL_STORAGE_KEY = 'nomor_parkir_bridge_url';
const PRINTER_CONFIG_STORAGE_KEY = 'nomor_parkir_printer_config';
const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:3001';

const RECONNECT_INITIAL_MS = 500;
const RECONNECT_MAX_MS = 4000;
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
  gateOpened: boolean;
  message: string;
}

type StatusListener = (
  state: BridgeConnectionState,
  status: HardwareBridgeStatus | null
) => void;
type EntryPressedListener = (event: HardwareBridgeEntryEvent) => void;

let activeSocket: WebSocket | null = null;
let reconnectTimer: number | null = null;
let backoffMs = RECONNECT_INITIAL_MS;
let connectionState: BridgeConnectionState = 'disconnected';
let lastStatus: HardwareBridgeStatus | null = null;
let lifecycleBound = false;
let shouldStayConnected = false;

let lastEntryTimestamp = '';
let lastEntryDispatchedAtMs = 0;

const statusListeners = new Set<StatusListener>();
const entryPressedListeners = new Set<EntryPressedListener>();

export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && window.nomorParkirDesktop?.isDesktop === true;
}

export function getHardwareBridgeBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const desktopUrl = window.nomorParkirDesktop?.bridgeUrl;
    if (typeof desktopUrl === 'string' && desktopUrl.trim().length > 0) {
      return desktopUrl.trim().replace(/\/+$/, '');
    }
    try {
      const saved = window.localStorage.getItem(BRIDGE_URL_STORAGE_KEY);
      if (saved && saved.trim().length > 0) {
        return saved.trim().replace(/\/+$/, '');
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return DEFAULT_BRIDGE_URL;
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
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const raw = window.localStorage.getItem(PRINTER_CONFIG_STORAGE_KEY);
    if (!raw) {
      return false;
    }
    const parsed = JSON.parse(raw) as { mode?: unknown };
    return parsed.mode === 'local_bridge';
  } catch {
    return false;
  }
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
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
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
  const delay = backoffMs;
  backoffMs = Math.min(RECONNECT_MAX_MS, backoffMs * 2);

  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    if (shouldStayConnected) {
      connectWebSocket();
    }
  }, delay);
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
  backoffMs = RECONNECT_INITIAL_MS;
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
    backoffMs = RECONNECT_INITIAL_MS;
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
    // onclose will handle state update & backoff scheduling cleanly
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
    const res = await fetch(`${getHardwareBridgeBaseUrl()}/api/status`, {
      method: 'GET',
      cache: 'no-store',
    });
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

export async function printRawEscPosViaBridge(
  bytes: Uint8Array,
  meta: BridgePrintMeta = {}
): Promise<BridgePrintResult> {
  const rawEscPosBase64 = uint8ArrayToBase64(bytes);
  try {
    const res = await fetch(`${getHardwareBridgeBaseUrl()}/api/printer/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...meta,
        rawEscPosBase64,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        status: res.status,
        gateOpened: false,
        message:
          data.error ||
          `Local Hardware Bridge gagal mencetak (HTTP ${res.status}).`,
      };
    }
    return {
      ok: true,
      status: res.status,
      gateOpened: false,
      message: meta.ticket_number
        ? `Karcis ${meta.ticket_number} dicetak via Local Hardware Bridge.`
        : 'Struk berhasil dikirim ke Local Hardware Bridge.',
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Bridge tidak dapat dijangkau.';
    return {
      ok: false,
      status: 0,
      gateOpened: false,
      message: `Gagal menghubungi Local Hardware Bridge (${reason}).`,
    };
  }
}

export async function printAndOpenEntryViaBridge(
  bytes: Uint8Array,
  meta: BridgePrintMeta = {}
): Promise<BridgePrintResult> {
  const rawEscPosBase64 = uint8ArrayToBase64(bytes);
  try {
    const res = await fetch(`${getHardwareBridgeBaseUrl()}/api/entry/print-and-open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...meta,
        rawEscPosBase64,
      }),
    });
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
        gateOpened: false,
        message:
          data.error ||
          'Gagal cetak di printer thermal — portal masuk TETAP TERTUTUP (fail-safe).',
      };
    }

    if (!res.ok) {
      return {
        ok: Boolean(data.printed),
        status: res.status,
        gateOpened: Boolean(data.gateOpened),
        message:
          data.error ||
          `Respons bridge HTTP ${res.status}${data.printed ? ' (karcis tercetak, cek koneksi Arduino)' : ''}.`,
      };
    }

    return {
      ok: true,
      status: res.status,
      gateOpened: Boolean(data.gateOpened),
      message: meta.ticket_number
        ? `Karcis ${meta.ticket_number} dicetak & portal masuk dibuka.`
        : 'Karcis dicetak & portal masuk dibuka.',
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Bridge tidak dapat dijangkau.';
    return {
      ok: false,
      status: 0,
      gateOpened: false,
      message: `Gagal menghubungi Local Hardware Bridge (${reason}).`,
    };
  }
}

export async function openEntryGateViaBridge(): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(`${getHardwareBridgeBaseUrl()}/api/gate/open-entry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        message: data.error || `Gagal membuka portal masuk (HTTP ${res.status}).`,
      };
    }
    return { ok: true, message: 'Portal masuk (CH1) dibuka.' };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Bridge tidak dapat dijangkau.';
    return { ok: false, message: `Gagal membuka portal masuk (${reason}).` };
  }
}

export async function openExitGateViaBridge(): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(`${getHardwareBridgeBaseUrl()}/api/gate/open-exit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || data.ok !== true) {
      return {
        ok: false,
        message: data.error || `Gagal membuka portal keluar (HTTP ${res.status}).`,
      };
    }
    return { ok: true, message: 'Portal keluar (CH2) dibuka.' };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Bridge tidak dapat dijangkau.';
    return { ok: false, message: `Gagal membuka portal keluar (${reason}).` };
  }
}
