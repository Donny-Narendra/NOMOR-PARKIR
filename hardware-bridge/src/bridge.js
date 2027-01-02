'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { WebSocket, WebSocketServer } = require('ws');
const { ArduinoManager, listSerialPorts } = require('./arduino');
const {
  printTicket,
  listWindowsPrinters,
  getActivePrinterSummary,
  VALID_PRINTER_MODES,
} = require('./printers');

const BIND_HOST = '127.0.0.1';
const MAX_JSON_BODY_BYTES = 1024 * 1024; // 1 MB
const DEFAULT_CONFIG_PATH = path.join(__dirname, '..', 'config.json');
const INDEX_HTML_PATH = path.join(__dirname, '..', 'public', 'index.html');

const DEFAULT_CONFIG = Object.freeze({
  bridgePort: 3001,
  arduinoPort: 'COM3',
  arduinoBaudRate: 115200,
  autoDetectArduino: true,
  reconnectIntervalMs: 3000,
  printerMode: 'usb',
  usbPrinterName: '',
  lanPrinterHost: '192.168.1.200',
  lanPrinterPort: 9100,
  simulatorHost: '127.0.0.1',
  simulatorPort: 9100,
  printerTimeoutMs: 3000,
  siteName: 'PARKIR WISATA',
  lostTicketFine: 0,
});

const ALLOWED_ORIGIN_PATTERNS = [
  /^https:\/\/[a-z0-9-]+\.nomor-parkir\.pages\.dev$/i,
  /^http:\/\/localhost(:\d+)?$/i,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/i,
];

/**
 * Checks whether an HTTP/WebSocket Origin header is permitted to access the local bridge.
 * @param {string | undefined | null} origin
 * @returns {boolean}
 */
function isAllowedOrigin(origin, extraAllowedOrigins = []) {
  if (typeof origin !== 'string' || !origin) {
    return false;
  }
  const normalized = origin.toLowerCase();
  if (normalized === 'https://nomor-parkir.pages.dev') {
    return true;
  }
  if (Array.isArray(extraAllowedOrigins)) {
    for (const extra of extraAllowedOrigins) {
      if (typeof extra === 'string' && extra.trim() && extra.trim().toLowerCase() === normalized) {
        return true;
      }
    }
  }
  return ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
}

/**
 * Applies CORS and Private Network Access (PNA) headers when the request Origin is allowed.
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {string[]} [extraAllowedOrigins]
 */
function applyCorsHeaders(req, res, extraAllowedOrigins = []) {
  const origin = req.headers.origin;
  if (!isAllowedOrigin(origin, extraAllowedOrigins)) {
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

/**
 * Writes a JSON response with UTF-8 content type.
 * @param {http.ServerResponse} res
 * @param {number} statusCode
 * @param {object} payload
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Safely reads and parses a JSON request body up to 1 MB.
 * Rejects invalid JSON with statusCode 400 and oversized payloads with statusCode 413.
 * @param {http.IncomingMessage} req
 * @returns {Promise<Record<string, unknown>>}
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (statusCode, message) => {
      if (settled) return;
      settled = true;
      const err = new Error(message);
      err.statusCode = statusCode;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        fail(413, 'Ukuran body JSON melebihi batas 1 MB.');
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      if (totalBytes === 0) {
        settled = true;
        resolve({});
        return;
      }

      const raw = Buffer.concat(chunks, totalBytes).toString('utf8').trim();
      if (!raw) {
        settled = true;
        resolve({});
        return;
      }

      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        fail(400, 'Body JSON tidak valid.');
        return;
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        fail(400, 'Body JSON harus berupa objek.');
        return;
      }

      settled = true;
      resolve(parsed);
    });

    req.on('error', (err) => {
      fail(400, `Gagal membaca body request: ${err && err.message ? err.message : err}`);
    });
  });
}

/**
 * Loads configuration from disk merged with defaults and optional overrides.
 * @param {string | null} configPath
 * @param {object | undefined} configOverride
 * @returns {object}
 */
function loadConfig(configPath, configOverride) {
  let fileConfig = {};
  if (typeof configPath === 'string' && configPath.trim() !== '') {
    try {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        fileConfig = parsed;
      }
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        console.warn(`[BRIDGE] Gagal membaca ${configPath}: ${err.message}. Menggunakan default.`);
      }
    }
  }

  const merged = {
    ...DEFAULT_CONFIG,
    ...fileConfig,
    ...(configOverride && typeof configOverride === 'object' ? configOverride : {}),
  };
  return merged;
}

/**
 * Atomically persists bridge configuration JSON to disk using a temporary file + rename.
 * @param {string | null} configPath
 * @param {object} nextConfig
 */
function saveConfig(configPath, nextConfig) {
  if (typeof configPath !== 'string' || configPath.trim() === '') {
    return;
  }
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });

  // Preserve unrelated desktop fields (e.g. targetUrl, autoStart, pinHash, pinSalt) already on disk
  let existingOnDisk = {};
  try {
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existingOnDisk = parsed;
      }
    }
  } catch {
    // Ignore malformed existing file and overwrite cleanly
  }

  const mergedToSave = {
    ...existingOnDisk,
    ...nextConfig,
  };

  const base = path.basename(configPath);
  const tmpPath = path.join(dir, `.${base}.tmp-${process.pid}-${Date.now()}`);
  const serialized = `${JSON.stringify(mergedToSave, null, 2)}\n`;

  try {
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, configPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup errors.
    }
    throw new Error(`Gagal menyimpan konfigurasi ke ${configPath}: ${err.message}`);
  }
}

/**
 * Parses and validates a printer port integer in range 1..65535.
 * @param {unknown} rawValue
 * @returns {number | null}
 */
function parseValidPort(rawValue) {
  if (typeof rawValue === 'boolean' || rawValue === null || rawValue === undefined) {
    return null;
  }
  if (typeof rawValue === 'string' && rawValue.trim() === '') {
    return null;
  }
  const num = Number(rawValue);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    return null;
  }
  return num;
}

/**
 * Creates the local HTTP + WebSocket Hardware Bridge server bound strictly to 127.0.0.1.
 * @param {object} [options={}]
 */
function createBridgeServer(options = {}) {
  const hasExplicitConfigPath = Object.prototype.hasOwnProperty.call(options, 'configPath');
  const configPath = hasExplicitConfigPath ? options.configPath : DEFAULT_CONFIG_PATH;
  const config = loadConfig(configPath, options.configOverride);

  const printTicketFn =
    typeof options.printTicketFn === 'function' ? options.printTicketFn : printTicket;
  const listWindowsPrintersFn =
    typeof options.listWindowsPrintersFn === 'function'
      ? options.listWindowsPrintersFn
      : listWindowsPrinters;
  const listSerialPortsFn =
    typeof options.listSerialPortsFn === 'function'
      ? options.listSerialPortsFn
      : listSerialPorts;
  const extraAllowedOrigins = Array.isArray(options.extraAllowedOrigins)
    ? options.extraAllowedOrigins.filter((item) => typeof item === 'string' && item.trim() !== '')
    : [];
  const onStatusChange =
    typeof options.onStatusChange === 'function' ? options.onStatusChange : null;
  const autoStartArduino = options.autoStartArduino !== false;

  const startedAtMs = Date.now();
  let wss = null;
  let running = false;

  function getActiveClientCount() {
    if (!wss) {
      return 0;
    }
    let count = 0;
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        count += 1;
      }
    }
    return count;
  }

  const arduino =
    options.arduinoManager ||
    new ArduinoManager({
      config,
      getActiveClientCount,
    });

  function getBoundPort() {
    const addr = server.address();
    if (addr && typeof addr === 'object' && typeof addr.port === 'number') {
      return addr.port;
    }
    return Number(config.bridgePort) || 3001;
  }

  function buildStatusPayload() {
    const uptimeSeconds = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
    const wsClients = getActiveClientCount();
    const port = getBoundPort();
    const arduinoStatus =
      arduino && typeof arduino.getStatus === 'function'
        ? arduino.getStatus()
        : {
            connected: false,
            activePort: null,
            configuredPort: config.arduinoPort || 'COM3',
            baudRate: Number(config.arduinoBaudRate) || 115200,
            autoDetect: config.autoDetectArduino !== false,
            lastError: 'ArduinoManager tidak tersedia',
          };

    return {
      ok: true,
      wsClients,
      uptimeSeconds,
      bridge: {
        host: BIND_HOST,
        port,
        uptimeSeconds,
        wsClients,
      },
      arduino: arduinoStatus,
      printer: getActivePrinterSummary(config),
      config: {
        siteName: config.siteName,
        lostTicketFine: config.lostTicketFine,
      },
    };
  }

  function broadcast(messageObj) {
    if (!wss) {
      return;
    }
    const serialized = JSON.stringify(messageObj);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(serialized);
        } catch {
          // Ignore send failures on closing sockets.
        }
      }
    }
  }

  async function handleRequest(req, res) {
    applyCorsHeaders(req, res, extraAllowedOrigins);

    const method = (req.method || 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', `http://${BIND_HOST}`).pathname;
    } catch {
      sendJson(res, 400, { ok: false, error: 'URL request tidak valid.' });
      return;
    }

    // Panel Uji Meja UI
    if (method === 'GET' && pathname === '/') {
      try {
        const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
      } catch (err) {
        sendJson(res, 500, {
          ok: false,
          error: `Gagal memuat Panel Uji Meja: ${err.message}`,
        });
      }
      return;
    }

    // Bridge status snapshot
    if (method === 'GET' && pathname === '/api/status') {
      sendJson(res, 200, buildStatusPayload());
      return;
    }

    // Enumerate installed Windows USB/spooler printers
    if (method === 'GET' && pathname === '/api/printers/usb') {
      try {
        const printers = await listWindowsPrintersFn();
        sendJson(res, 200, { ok: true, printers: Array.isArray(printers) ? printers : [] });
      } catch (err) {
        sendJson(res, 500, {
          ok: false,
          error: err && err.message ? err.message : String(err),
        });
      }
      return;
    }

    // Switch & persist active printer configuration
    if (method === 'POST' && pathname === '/api/config/printer') {
      const body = await readJsonBody(req);
      const rawMode =
        typeof body.printerMode === 'string' ? body.printerMode.trim().toLowerCase() : '';

      if (!VALID_PRINTER_MODES.includes(rawMode)) {
        sendJson(res, 400, {
          ok: false,
          error: `printerMode tidak valid. Pilihan valid: ${VALID_PRINTER_MODES.join(', ')}.`,
        });
        return;
      }

      let nextUsbPrinterName = config.usbPrinterName;
      if (Object.prototype.hasOwnProperty.call(body, 'usbPrinterName')) {
        if (typeof body.usbPrinterName !== 'string') {
          sendJson(res, 400, { ok: false, error: 'usbPrinterName harus berupa teks.' });
          return;
        }
        nextUsbPrinterName = body.usbPrinterName.trim();
      }

      let nextLanPrinterHost = config.lanPrinterHost;
      if (Object.prototype.hasOwnProperty.call(body, 'lanPrinterHost')) {
        if (typeof body.lanPrinterHost !== 'string' || !body.lanPrinterHost.trim()) {
          sendJson(res, 400, { ok: false, error: 'lanPrinterHost harus berupa teks non-kosong.' });
          return;
        }
        nextLanPrinterHost = body.lanPrinterHost.trim();
      }

      let nextLanPrinterPort = config.lanPrinterPort;
      if (Object.prototype.hasOwnProperty.call(body, 'lanPrinterPort')) {
        const parsedPort = parseValidPort(body.lanPrinterPort);
        if (parsedPort === null) {
          sendJson(res, 400, {
            ok: false,
            error: 'lanPrinterPort harus bilangan bulat antara 1 hingga 65535.',
          });
          return;
        }
        nextLanPrinterPort = parsedPort;
      }

      if (rawMode === 'lan' && (!nextLanPrinterHost || !String(nextLanPrinterHost).trim())) {
        sendJson(res, 400, { ok: false, error: 'lanPrinterHost wajib diisi untuk mode LAN.' });
        return;
      }

      const candidateConfig = {
        ...config,
        printerMode: rawMode,
        usbPrinterName: nextUsbPrinterName,
        lanPrinterHost: nextLanPrinterHost,
        lanPrinterPort: nextLanPrinterPort,
      };

      saveConfig(configPath, candidateConfig);
      Object.assign(config, candidateConfig);

      const status = buildStatusPayload();
      broadcastStatus();

      sendJson(res, 200, { ok: true, status });
      return;
    }

    // FAIL-SAFE: Print ticket FIRST, open entry gate ONLY after print succeeds
    if (method === 'POST' && pathname === '/api/entry/print-and-open') {
      const body = await readJsonBody(req);

      let printResult;
      try {
        printResult = await printTicketFn(body, config);
      } catch (err) {
        sendJson(res, 502, {
          ok: false,
          stage: 'printer',
          gateOpened: false,
          error: err && err.message ? err.message : String(err),
        });
        return;
      }

      let gateResult;
      try {
        gateResult = await arduino.sendCommand('OPEN_ENTRY');
      } catch (err) {
        sendJson(res, 503, {
          ok: false,
          stage: 'arduino',
          printed: true,
          gateOpened: false,
          printResult,
          error: err && err.message ? err.message : String(err),
        });
        return;
      }

      sendJson(res, 200, {
        ok: true,
        printed: true,
        gateOpened: true,
        printResult,
        gateResult,
      });
      return;
    }

    // Print test ticket WITHOUT triggering Arduino gate relay
    if (method === 'POST' && pathname === '/api/printer/test') {
      const body = await readJsonBody(req);
      const resolvedTicketNumber = body.ticketNumber ?? body.ticket_number ?? '119999';
      const resolvedSiteName = body.siteName ?? body.site_name ?? config.siteName;
      const resolvedFooterMessage = body.footerMessage ?? body.footer_message;
      const resolvedBarcodeMode = body.barcodeMode ?? body.barcode_mode;
      const ticketPayload = {
        ...body,
        ticket_number: resolvedTicketNumber,
        site_name: resolvedSiteName,
        vehicle_name: body.vehicleName ?? body.vehicle_name ?? 'Ditentukan di Keluar',
        rate_text:
          body.rateText ?? body.rate_text ?? 'KARCIS UJI PRINTER (QR 6 DIGIT)',
        lost_ticket_fine:
          body.lostTicketFine ?? body.lost_ticket_fine ?? config.lostTicketFine,
      };
      if (resolvedFooterMessage !== undefined) {
        ticketPayload.footerMessage = resolvedFooterMessage;
      }
      if (resolvedBarcodeMode !== undefined) {
        ticketPayload.barcodeMode = resolvedBarcodeMode;
      }

      try {
        const printResult = await printTicketFn(ticketPayload, config);
        sendJson(res, 200, {
          ok: true,
          ticket_number: ticketPayload.ticket_number,
          printResult,
        });
      } catch (err) {
        sendJson(res, 502, {
          ok: false,
          stage: 'printer',
          error: err && err.message ? err.message : String(err),
        });
      }
      return;
    }

    // Print ticket / raw ESC/POS WITHOUT triggering Arduino gate relay
    if (method === 'POST' && pathname === '/api/printer/print') {
      const body = await readJsonBody(req);
      try {
        const printResult = await printTicketFn(body, config);
        sendJson(res, 200, {
          ok: true,
          printed: true,
          printResult,
        });
      } catch (err) {
        sendJson(res, 502, {
          ok: false,
          stage: 'printer',
          error: err && err.message ? err.message : String(err),
        });
      }
      return;
    }

    // List available serial COM ports
    if (method === 'GET' && pathname === '/api/arduino/ports') {
      try {
        const ports = await listSerialPortsFn();
        sendJson(res, 200, { ok: true, ports: Array.isArray(ports) ? ports : [] });
      } catch (err) {
        sendJson(res, 500, {
          ok: false,
          error: err && err.message ? err.message : String(err),
        });
      }
      return;
    }

    // Emergency restart Arduino serial connection
    if (method === 'POST' && pathname === '/api/arduino/restart') {
      try {
        const status = await restartArduino();
        sendJson(res, 200, { ok: true, status });
      } catch (err) {
        sendJson(res, 500, {
          ok: false,
          stage: 'arduino',
          error: err && err.message ? err.message : String(err),
        });
      }
      return;
    }

    // Open Entry Gate (CH1) + alias
    if (method === 'POST' && (pathname === '/api/gate/open-entry' || pathname === '/open-entry')) {
      try {
        const gateResult = await arduino.sendCommand('OPEN_ENTRY');
        sendJson(res, 200, { ok: true, gateResult });
      } catch (err) {
        sendJson(res, 503, {
          ok: false,
          stage: 'arduino',
          error: err && err.message ? err.message : String(err),
        });
      }
      return;
    }

    // Open Exit Gate (CH2) + alias
    if (method === 'POST' && (pathname === '/api/gate/open-exit' || pathname === '/open-exit')) {
      try {
        const gateResult = await arduino.sendCommand('OPEN_EXIT');
        sendJson(res, 200, { ok: true, gateResult });
      } catch (err) {
        sendJson(res, 503, {
          ok: false,
          stage: 'arduino',
          error: err && err.message ? err.message : String(err),
        });
      }
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Endpoint tidak ditemukan' });
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      const statusCode =
        err && Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 600
          ? err.statusCode
          : 500;
      sendJson(res, statusCode, {
        ok: false,
        error: err && err.message ? err.message : 'Terjadi kesalahan internal pada bridge.',
      });
    });
  });

  wss = new WebSocketServer({
    server,
    verifyClient: ({ origin }) => {
      if (!origin || origin === 'null') {
        return true;
      }
      return isAllowedOrigin(origin, extraAllowedOrigins);
    },
  });

  const notifyStatusChange = (statusSnapshot) => {
    if (!onStatusChange) {
      return;
    }
    try {
      onStatusChange(statusSnapshot);
    } catch {
      // Never let external status hook crash the bridge.
    }
  };

  const broadcastStatus = () => {
    const status = buildStatusPayload();
    broadcast({
      type: 'STATUS',
      data: status,
      timestamp: new Date().toISOString(),
    });
    notifyStatusChange(status);
  };

  wss.on('connection', (ws) => {
    try {
      ws.send(
        JSON.stringify({
          type: 'STATUS',
          data: buildStatusPayload(),
          timestamp: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore send errors during immediate close.
    }

    ws.on('close', () => {
      broadcastStatus();
    });

    ws.on('error', () => {
      // Keep bridge alive on malformed client sockets.
    });
  });

  const onArduinoStatus = () => {
    broadcastStatus();
  };

  const onArduinoEntryPressed = (payload) => {
    const timestamp =
      payload && typeof payload.timestamp === 'string'
        ? payload.timestamp
        : new Date().toISOString();
    broadcast({
      type: 'ENTRY_PRESSED',
      timestamp,
    });
  };

  if (arduino && typeof arduino.on === 'function') {
    arduino.on('status', onArduinoStatus);
    arduino.on('entry_pressed', onArduinoEntryPressed);
  }

  function start() {
    if (running) {
      return Promise.resolve(server.address());
    }

    const listenPort =
      config.bridgePort !== undefined && config.bridgePort !== null
        ? Number(config.bridgePort)
        : 3001;

    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = async () => {
        server.removeListener('error', onError);
        running = true;
        if (autoStartArduino && arduino && typeof arduino.start === 'function') {
          void arduino.start();
        }
        notifyStatusChange(buildStatusPayload());
        resolve(server.address());
      };

      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(listenPort, BIND_HOST);
    });
  }

  async function stop() {
    if (arduino && typeof arduino.removeListener === 'function') {
      arduino.removeListener('status', onArduinoStatus);
      arduino.removeListener('entry_pressed', onArduinoEntryPressed);
    }

    if (arduino && typeof arduino.stop === 'function') {
      await arduino.stop();
    }

    if (wss) {
      for (const client of wss.clients) {
        try {
          client.terminate();
        } catch {
          // Ignore close errors.
        }
      }
      await new Promise((resolve) => {
        wss.close(() => resolve());
      });
    }

    if (running || server.listening) {
      await new Promise((resolve) => {
        server.close(() => {
          running = false;
          resolve();
        });
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
      });
    }
  }

  function getConfig() {
    return { ...config };
  }

  async function restartArduino(restartOpts = {}) {
    if (arduino && typeof arduino.restart === 'function') {
      await arduino.restart(restartOpts);
    }
    const status = buildStatusPayload();
    broadcastStatus();
    return status;
  }

  async function updateConfig(partialConfig = {}) {
    if (!partialConfig || typeof partialConfig !== 'object') {
      return buildStatusPayload();
    }

    const arduinoChanged =
      (Object.prototype.hasOwnProperty.call(partialConfig, 'arduinoPort') &&
        partialConfig.arduinoPort !== config.arduinoPort) ||
      (Object.prototype.hasOwnProperty.call(partialConfig, 'arduinoBaudRate') &&
        Number(partialConfig.arduinoBaudRate) !== Number(config.arduinoBaudRate)) ||
      (Object.prototype.hasOwnProperty.call(partialConfig, 'autoDetectArduino') &&
        Boolean(partialConfig.autoDetectArduino) !== Boolean(config.autoDetectArduino));

    const nextConfig = {
      ...config,
      ...partialConfig,
    };

    saveConfig(configPath, nextConfig);
    Object.assign(config, nextConfig);

    if (arduino && typeof arduino.updateConfig === 'function') {
      arduino.updateConfig(nextConfig);
    }

    if (arduinoChanged && arduino && typeof arduino.restart === 'function') {
      await arduino.restart({ delayMs: 1500 });
    }

    broadcastStatus();
    return buildStatusPayload();
  }

  return {
    server,
    wss,
    arduino,
    start,
    stop,
    getConfig,
    getStatus: buildStatusPayload,
    restartArduino,
    updateConfig,
  };
}

if (require.main === module) {
  const bridge = createBridgeServer();

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[BRIDGE] Menerima ${signal}, mematikan bridge secara bersih...`);
    await bridge.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  bridge
    .start()
    .then((addr) => {
      const cfg = bridge.getConfig();
      const printer = getActivePrinterSummary(cfg);
      const arduinoStatus = bridge.arduino.getStatus();
      console.log('====================================================');
      console.log(' NOMOR-PARKIR Local Hardware Bridge aktif');
      console.log(` Panel Uji Meja : http://${BIND_HOST}:${addr.port}`);
      console.log(` WebSocket      : ws://${BIND_HOST}:${addr.port}`);
      console.log(` Mode Printer   : ${printer.mode.toUpperCase()} (${printer.target})`);
      console.log(
        ` Arduino Nano   : ${arduinoStatus.configuredPort} @ ${arduinoStatus.baudRate} baud (auto-detect: ${
          arduinoStatus.autoDetect ? 'ON' : 'OFF'
        })`
      );
      console.log('====================================================');
      console.log('[BRIDGE] Tekan Ctrl+C untuk menghentikan server.');
    })
    .catch((err) => {
      console.error('[BRIDGE] Gagal menjalankan server:', err.message);
      process.exit(1);
    });
}

module.exports = {
  createBridgeServer,
  isAllowedOrigin,
};
