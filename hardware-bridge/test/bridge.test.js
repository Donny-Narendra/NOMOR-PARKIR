'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WebSocket } = require('ws');

const { buildTicketBuffer, ESC_POS } = require('../src/escpos');
const { ArduinoManager } = require('../src/arduino');
const { sendRawToTcp } = require('../src/printers/lanTransport');
const { createSimulatorServer } = require('../src/simulator');
const { createBridgeServer, isAllowedOrigin } = require('../src/bridge');

const REAL_CONFIG_PATH = path.join(__dirname, '..', 'config.json');

/**
 * Creates a deterministic in-memory ArduinoManager mock backed by EventEmitter.
 */
function createMockArduino({ connected = true } = {}) {
  const emitter = new EventEmitter();
  const sentCommands = [];

  return {
    sentCommands,
    on: emitter.on.bind(emitter),
    removeListener: emitter.removeListener.bind(emitter),
    emit: emitter.emit.bind(emitter),
    getStatus() {
      return {
        connected,
        activePort: connected ? 'COM3' : null,
        configuredPort: 'COM3',
        baudRate: 115200,
        autoDetect: true,
        lastError: connected ? null : 'Mock disconnected',
      };
    },
    async start() {},
    async stop() {},
    async sendCommand(command) {
      if (!connected) {
        throw new Error('Arduino mock tidak terhubung.');
      }
      sentCommands.push(command);
      return { ok: true, command, port: 'COM3' };
    },
  };
}

/**
 * Creates an isolated temporary config.json cloned from defaults for test mutations.
 */
function createTempConfig(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'np-bridge-test-'));
  const configPath = path.join(dir, 'config.json');
  const baseConfig = {
    bridgePort: 0,
    arduinoPort: 'COM3',
    arduinoBaudRate: 115200,
    autoDetectArduino: true,
    reconnectIntervalMs: 3000,
    printerMode: 'simulator',
    usbPrinterName: '',
    lanPrinterHost: '192.168.1.200',
    lanPrinterPort: 9100,
    simulatorHost: '127.0.0.1',
    simulatorPort: 9100,
    printerTimeoutMs: 1500,
    siteName: 'PARKIR WISATA',
    lostTicketFine: 15000,
    ...overrides,
  };
  fs.writeFileSync(configPath, `${JSON.stringify(baseConfig, null, 2)}\n`, 'utf8');

  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  return configPath;
}

/**
 * Waits until predicate returns true or throws on timeout.
 */
async function waitFor(predicate, timeoutMs = 2000, intervalMs = 20) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`waitFor timeout setelah ${timeoutMs}ms`);
}

/**
 * Starts the simulator on preferredPort, falling back to ephemeral port 0 if busy.
 */
async function startSimulatorWithFallback(preferredPort) {
  const sim = createSimulatorServer({ host: '127.0.0.1', port: preferredPort, silent: true });
  try {
    const addr = await sim.start();
    return { sim, port: addr.port };
  } catch (err) {
    if (err && (err.code === 'EADDRINUSE' || err.code === 'EACCES') && preferredPort !== 0) {
      const fallback = createSimulatorServer({ host: '127.0.0.1', port: 0, silent: true });
      const addr = await fallback.start();
      return { sim: fallback, port: addr.port };
    }
    throw err;
  }
}

/**
 * Reserves an ephemeral port then immediately closes it to yield a guaranteed-dead TCP target.
 */
async function getClosedTcpPort() {
  const tempSim = createSimulatorServer({ host: '127.0.0.1', port: 0, silent: true });
  const addr = await tempSim.start();
  const deadPort = addr.port;
  await tempSim.stop();
  return deadPort;
}

/**
 * Reads the next parsed JSON message from an open WebSocket client with a timeout.
 */
function nextWsMessage(ws, predicate = () => true, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeListener('message', onMessage);
      reject(new Error(`Timeout menunggu pesan WebSocket (${timeoutMs}ms)`));
    }, timeoutMs);

    const onMessage = (raw) => {
      let parsed;
      try {
        parsed = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (predicate(parsed)) {
        clearTimeout(timer);
        ws.removeListener('message', onMessage);
        resolve(parsed);
      }
    };

    ws.on('message', onMessage);
  });
}

test('Test 1 — ESC/POS Builder menghasilkan Init, Hero 3x3, QR 6 digit, Feed, Auto-Cutter, teks wajib, dan passthrough rawEscPosBase64', () => {
  const buf = buildTicketBuffer({
    ticket_number: '119999',
    site_name: 'PARKIR WISATA',
    lost_ticket_fine: 15000,
  });

  // Init ESC @
  assert.ok(buf.includes(ESC_POS.ESC_INIT), 'Harus memuat byte Init 0x1B 0x40');
  // Hero Block GS ! 0x22
  assert.ok(buf.includes(ESC_POS.SIZE_HERO), 'Harus memuat byte Hero Block 0x1D 0x21 0x22');

  // Native QR store header (GS ( k pL pH 1 P 0) diikuti '119999'
  const qrPayload = Buffer.from('119999', 'ascii');
  const storeLen = qrPayload.length + 3;
  const expectedQrStore = Buffer.concat([
    Buffer.from([0x1d, 0x28, 0x6b, storeLen & 0xff, (storeLen >> 8) & 0xff, 0x31, 0x50, 0x30]),
    qrPayload,
  ]);
  assert.ok(
    buf.includes(expectedQrStore),
    'Harus memuat perintah native QR 0x1D 0x28 0x6B + store 0x31 0x50 0x30 + "119999"'
  );

  // Feed 4 & Auto-Cutter GS V 66 0
  assert.ok(buf.includes(ESC_POS.FEED_4), 'Harus memuat byte Feed 0x1B 0x64 0x04');
  assert.ok(buf.includes(ESC_POS.AUTO_CUTTER), 'Harus memuat byte Auto-Cutter 0x1D 0x56 0x42 0x00');

  // Teks wajib karcis
  const ascii = buf.toString('latin1');
  assert.ok(ascii.includes('PARKIR WISATA'));
  assert.ok(ascii.includes('KARCIS PARKIR MASUK'));
  assert.ok(ascii.includes('Ditentukan di Keluar'));
  assert.ok(ascii.includes('SIMPAN KARCIS INI'));
  assert.ok(ascii.includes('STNK'));
  assert.ok(ascii.includes('15.000'));

  // Jalur rawEscPosBase64: passthrough byte identik tanpa tambahan
  const customRaw = Buffer.from([0x1b, 0x40, 0x41, 0x42, 0x0a, 0x1d, 0x56, 0x42, 0x00]);
  const passthroughBuf = buildTicketBuffer({
    rawEscPosBase64: customRaw.toString('base64'),
    ticket_number: '999999',
  });
  assert.deepEqual(passthroughBuf, customRaw);
});

test('Test 2 — Integrasi lanTransport.js -> simulator.js mengekstrak QR 6 digit, teks, dan Auto-Cutter', async (t) => {
  const { sim, port } = await startSimulatorWithFallback(9100);
  t.after(async () => {
    await sim.stop();
  });

  const buffer = buildTicketBuffer({
    ticket_number: '120042',
    site_name: 'PARKIR WISATA',
  });

  const sendResult = await sendRawToTcp({
    host: '127.0.0.1',
    port,
    buffer,
    timeoutMs: 2000,
  });
  assert.equal(sendResult.ok, true);
  assert.equal(sendResult.bytesSent, buffer.length);

  await waitFor(() => sim.jobs.length === 1);
  const job = sim.jobs[0];
  assert.equal(job.parsed.primaryQrCode, '120042');
  assert.equal(job.parsed.hasAutoCutter, true);
  assert.ok(job.parsed.rawText.includes('PARKIR WISATA'));
});

test('Test 3 — Fail-Safe Cetak-Baru-Buka: simulator mati mengembalikan HTTP 502 dan TIDAK mengirim OPEN_ENTRY', async (t) => {
  const deadPort = await getClosedTcpPort();
  const mockArduino = createMockArduino({ connected: true });
  const tempConfigPath = createTempConfig(t, {
    printerMode: 'simulator',
    simulatorHost: '127.0.0.1',
    simulatorPort: deadPort,
    printerTimeoutMs: 1000,
  });

  const bridge = createBridgeServer({
    configPath: tempConfigPath,
    configOverride: { bridgePort: 0 },
    arduinoManager: mockArduino,
    autoStartArduino: false,
  });
  const addr = await bridge.start();
  t.after(async () => {
    await bridge.stop();
  });

  const response = await fetch(`http://127.0.0.1:${addr.port}/api/entry/print-and-open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket_number: '120099' }),
  });

  assert.equal(response.status, 502);
  const json = await response.json();
  assert.equal(json.ok, false);
  assert.equal(json.stage, 'printer');
  assert.equal(json.gateOpened, false);
  assert.equal(mockArduino.sentCommands.length, 0, 'OPEN_ENTRY TIDAK boleh dikirim saat cetak gagal!');
});

test('Test 4 — Sukses cetak-baru-buka, test print, alias gate, persistensi config, WS events, dan CORS/PNA', async (t) => {
  const originalRealConfig = fs.readFileSync(REAL_CONFIG_PATH, 'utf8');
  const { sim, port: simPort } = await startSimulatorWithFallback(0);
  const mockArduino = createMockArduino({ connected: true });
  const tempConfigPath = createTempConfig(t, {
    printerMode: 'simulator',
    simulatorHost: '127.0.0.1',
    simulatorPort: simPort,
    printerTimeoutMs: 1500,
  });

  const bridge = createBridgeServer({
    configPath: tempConfigPath,
    configOverride: { bridgePort: 0 },
    arduinoManager: mockArduino,
    autoStartArduino: false,
  });
  const addr = await bridge.start();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const ws = new WebSocket(`ws://127.0.0.1:${addr.port}`);
  t.after(async () => {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.terminate();
    }
    await bridge.stop();
    await sim.stop();
  });

  // 4a. WS STATUS saat koneksi pertama + event ENTRY_PRESSED
  const initialStatusMsg = await nextWsMessage(ws, (m) => m.type === 'STATUS');
  assert.equal(initialStatusMsg.data.ok, true);
  assert.equal(initialStatusMsg.data.wsClients, 1);
  assert.equal(initialStatusMsg.data.bridge.wsClients, 1);
  assert.equal(initialStatusMsg.data.printer.mode, 'simulator');

  const entryTimestamp = new Date().toISOString();
  const entryPressedPromise = nextWsMessage(ws, (m) => m.type === 'ENTRY_PRESSED');
  mockArduino.emit('entry_pressed', { type: 'ENTRY_PRESSED', timestamp: entryTimestamp });
  const entryPressedMsg = await entryPressedPromise;
  assert.equal(entryPressedMsg.timestamp, entryTimestamp);

  // 4b. Sukses POST /api/entry/print-and-open
  const printOpenRes = await fetch(`${baseUrl}/api/entry/print-and-open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket_number: '120100' }),
  });
  assert.equal(printOpenRes.status, 200);
  const printOpenJson = await printOpenRes.json();
  assert.equal(printOpenJson.ok, true);
  assert.equal(printOpenJson.printed, true);
  assert.equal(printOpenJson.gateOpened, true);

  await waitFor(() => sim.jobs.length === 1);
  assert.equal(sim.jobs[0].parsed.primaryQrCode, '120100');
  assert.equal(sim.jobs[0].parsed.hasAutoCutter, true);
  assert.deepEqual(mockArduino.sentCommands, ['OPEN_ENTRY']);

  // 4c. POST /api/printer/test tidak boleh memicu OPEN_ENTRY
  const testPrintRes = await fetch(`${baseUrl}/api/printer/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(testPrintRes.status, 200);
  const testPrintJson = await testPrintRes.json();
  assert.equal(testPrintJson.ok, true);
  assert.equal(testPrintJson.ticket_number, '119999');

  await waitFor(() => sim.jobs.length === 2);
  assert.equal(sim.jobs[1].parsed.primaryQrCode, '119999');
  assert.deepEqual(mockArduino.sentCommands, ['OPEN_ENTRY']);

  // 4d. Alias POST /open-entry dan POST /open-exit
  const openEntryRes = await fetch(`${baseUrl}/open-entry`, { method: 'POST' });
  assert.equal(openEntryRes.status, 200);
  const openExitRes = await fetch(`${baseUrl}/open-exit`, { method: 'POST' });
  assert.equal(openExitRes.status, 200);
  assert.deepEqual(mockArduino.sentCommands, ['OPEN_ENTRY', 'OPEN_ENTRY', 'OPEN_EXIT']);

  // 4e. Validasi & persistensi POST /api/config/printer
  const invalidConfigRes = await fetch(`${baseUrl}/api/config/printer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ printerMode: 'invalid' }),
  });
  assert.equal(invalidConfigRes.status, 400);

  const malformedJsonRes = await fetch(`${baseUrl}/api/config/printer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{broken-json',
  });
  assert.equal(malformedJsonRes.status, 400);

  const statusBroadcastPromise = nextWsMessage(
    ws,
    (m) => m.type === 'STATUS' && m.data && m.data.printer && m.data.printer.mode === 'lan'
  );
  const saveLanRes = await fetch(`${baseUrl}/api/config/printer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      printerMode: 'lan',
      lanPrinterHost: '192.168.1.210',
      lanPrinterPort: 9100,
    }),
  });
  assert.equal(saveLanRes.status, 200);
  const saveLanJson = await saveLanRes.json();
  assert.equal(saveLanJson.ok, true);
  assert.equal(saveLanJson.status.printer.mode, 'lan');

  const persisted = JSON.parse(fs.readFileSync(tempConfigPath, 'utf8'));
  assert.equal(persisted.printerMode, 'lan');
  assert.equal(persisted.lanPrinterHost, '192.168.1.210');
  assert.equal(persisted.lanPrinterPort, 9100);

  const broadcastMsg = await statusBroadcastPromise;
  assert.equal(broadcastMsg.data.printer.target, '192.168.1.210:9100');

  // 4f. Header CORS & Private Network Access (allowed vs disallowed)
  assert.equal(isAllowedOrigin('https://nomor-parkir.pages.dev'), true);
  assert.equal(isAllowedOrigin('https://preview-abc.nomor-parkir.pages.dev'), true);
  assert.equal(isAllowedOrigin('http://localhost:5173'), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:3001'), true);
  assert.equal(isAllowedOrigin('https://evil.example.com'), false);

  const preflightRes = await fetch(`${baseUrl}/api/entry/print-and-open`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://nomor-parkir.pages.dev',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Private-Network': 'true',
    },
  });
  assert.equal(preflightRes.status, 204);
  assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'https://nomor-parkir.pages.dev');
  assert.equal(preflightRes.headers.get('access-control-allow-private-network'), 'true');

  const blockedRes = await fetch(`${baseUrl}/api/status`, {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(blockedRes.headers.get('access-control-allow-origin'), null);

  // Pastikan config.json asli repo tidak berubah
  assert.equal(fs.readFileSync(REAL_CONFIG_PATH, 'utf8'), originalRealConfig);
});

test('Test 5 — Endpoint GET /api/status, GET /api/printers/usb, dan GET / Panel Uji Meja', async (t) => {
  const mockArduino = createMockArduino({ connected: false });
  const tempConfigPath = createTempConfig(t);

  const bridge = createBridgeServer({
    configPath: tempConfigPath,
    configOverride: { bridgePort: 0 },
    arduinoManager: mockArduino,
    autoStartArduino: false,
  });
  const addr = await bridge.start();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  t.after(async () => {
    await bridge.stop();
  });

  const statusRes = await fetch(`${baseUrl}/api/status`);
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.equal(statusJson.ok, true);
  assert.ok(statusJson.bridge && typeof statusJson.bridge === 'object');
  assert.ok(statusJson.arduino && typeof statusJson.arduino === 'object');
  assert.ok(statusJson.printer && typeof statusJson.printer === 'object');
  assert.equal(typeof statusJson.wsClients, 'number');
  assert.equal(typeof statusJson.bridge.wsClients, 'number');
  assert.equal(typeof statusJson.uptimeSeconds, 'number');

  const printersRes = await fetch(`${baseUrl}/api/printers/usb`);
  assert.equal(printersRes.status, 200);
  const printersJson = await printersRes.json();
  assert.equal(printersJson.ok, true);
  assert.equal(Array.isArray(printersJson.printers), true);

  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  assert.ok((htmlRes.headers.get('content-type') || '').includes('text/html'));
  const htmlBody = await htmlRes.text();
  assert.ok(htmlBody.includes('Panel Uji Meja'));

  const notFoundRes = await fetch(`${baseUrl}/api/tidak-ada`);
  assert.equal(notFoundRes.status, 404);
});

test('Test 6 — ArduinoManager.restart(), POST /api/arduino/restart, POST /api/printer/print, dan persistensi field desktop di config.json', async (t) => {
  // 6a. Uji siklus restart ArduinoManager tanpa duplikasi listener ENTRY_PRESSED
  const createdPorts = [];
  class FakeParser extends EventEmitter {}
  class FakeSerialPort extends EventEmitter {
    constructor(opts) {
      super();
      this.path = opts.path;
      this.baudRate = opts.baudRate;
      this.isOpen = false;
      this.closedCount = 0;
      this.parser = null;
      createdPorts.push(this);
    }
    pipe(parser) {
      this.parser = parser;
      return parser;
    }
    open(cb) {
      this.isOpen = true;
      this.emit('open');
      if (cb) cb(null);
    }
    close(cb) {
      this.isOpen = false;
      this.closedCount += 1;
      this.emit('close');
      if (cb) cb(null);
    }
    static async list() {
      return [{ path: 'COM7', vendorId: '1a86' }];
    }
  }

  let entryEvents = 0;
  const arduinoMgr = new ArduinoManager({
    config: { arduinoPort: 'COM7', arduinoBaudRate: 115200, autoDetectArduino: true },
    getActiveClientCount: () => 1,
    SerialPortClass: FakeSerialPort,
    ReadlineParserClass: FakeParser,
    logger: { info() {}, warn() {}, log() {} },
  });
  arduinoMgr.on('entry_pressed', () => {
    entryEvents += 1;
  });

  await arduinoMgr.start();
  assert.equal(createdPorts.length, 1);
  assert.equal(arduinoMgr.getStatus().connected, true);

  createdPorts[0].parser.emit('data', 'ENTRY_PRESSED\r');
  assert.equal(entryEvents, 1);

  const afterRestart = await arduinoMgr.restart({ delayMs: 25 });
  assert.equal(afterRestart.connected, true);
  assert.equal(createdPorts[0].closedCount, 1);
  assert.equal(createdPorts.length, 2);

  // Old detached parser must NOT trigger events; new parser triggers exactly 1 event
  createdPorts[0].parser.emit('data', 'ENTRY_PRESSED\r');
  assert.equal(entryEvents, 1);
  createdPorts[1].parser.emit('data', 'ENTRY_PRESSED\r');
  assert.equal(entryEvents, 2);
  await arduinoMgr.stop();

  // 6b. Uji POST /api/printer/print, POST /api/arduino/restart, GET /api/arduino/ports, dan preservasi key desktop
  const { sim, port: simPort } = await startSimulatorWithFallback(0);
  const tempConfigPath = createTempConfig(t, {
    printerMode: 'simulator',
    simulatorHost: '127.0.0.1',
    simulatorPort: simPort,
    targetUrl: 'https://nomor-parkir.pages.dev',
    pinHash: 'deadbeef',
    pinSalt: 'cafebabe',
  });

  let restartCalled = 0;
  const mockArduino = {
    ...createMockArduino({ connected: true }),
    async restart() {
      restartCalled += 1;
      return this.getStatus();
    },
  };

  const statusUpdates = [];
  const bridge = createBridgeServer({
    configPath: tempConfigPath,
    configOverride: { bridgePort: 0 },
    arduinoManager: mockArduino,
    autoStartArduino: false,
    onStatusChange: (s) => statusUpdates.push(s),
  });
  const addr = await bridge.start();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  t.after(async () => {
    await bridge.stop();
    await sim.stop();
  });

  const rawBuf = buildTicketBuffer({ ticket_number: '130001', site_name: 'PARKIR WISATA' });
  const printRes = await fetch(`${baseUrl}/api/printer/print`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rawEscPosBase64: rawBuf.toString('base64') }),
  });
  assert.equal(printRes.status, 200);
  await waitFor(() => sim.jobs.length === 1);
  assert.equal(sim.jobs[0].parsed.primaryQrCode, '130001');
  assert.equal(mockArduino.sentCommands.length, 0);

  const restartRes = await fetch(`${baseUrl}/api/arduino/restart`, { method: 'POST' });
  assert.equal(restartRes.status, 200);
  assert.equal(restartCalled, 1);

  const portsRes = await fetch(`${baseUrl}/api/arduino/ports`);
  assert.equal(portsRes.status, 200);
  const portsJson = await portsRes.json();
  assert.equal(portsJson.ok, true);
  assert.equal(Array.isArray(portsJson.ports), true);

  // Saving printer config must preserve pinHash, pinSalt, targetUrl on disk
  const cfgRes = await fetch(`${baseUrl}/api/config/printer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ printerMode: 'simulator' }),
  });
  assert.equal(cfgRes.status, 200);
  const saved = JSON.parse(fs.readFileSync(tempConfigPath, 'utf8'));
  assert.equal(saved.pinHash, 'deadbeef');
  assert.equal(saved.pinSalt, 'cafebabe');
  assert.equal(saved.targetUrl, 'https://nomor-parkir.pages.dev');
  assert.ok(statusUpdates.length >= 1);
});
