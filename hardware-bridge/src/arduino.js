'use strict';

const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const { SerialPort, ReadlineParser } = require('serialport');

/**
 * Known USB-Serial bridge Vendor IDs for Arduino Nano and compatible boards:
 * FTDI (0403), WCH CH340/CH341 (1a86), Silicon Labs CP210x (10c4), Arduino (2341).
 */
const ARDUINO_KNOWN_VIDS = Object.freeze(['0403', '1a86', '10c4', '2341']);
const DEFAULT_BAUD_RATE = 115200;
const DEFAULT_RECONNECT_INTERVAL_MS = 3000;
const DEFAULT_CONFIGURED_PORT = 'COM3';

/**
 * Normalizes a serial port vendor ID to lowercase hex without a leading 0x prefix.
 * Falls back to parsing VID_XXXX from Windows PnP ID when vendorId is omitted.
 * @param {object} port
 * @returns {string}
 */
function normalizeVendorId(port) {
  if (!port || typeof port !== 'object') {
    return '';
  }
  if (port.vendorId != null && String(port.vendorId).trim() !== '') {
    return String(port.vendorId).trim().toLowerCase().replace(/^0x/, '');
  }
  if (typeof port.pnpId === 'string') {
    const match = port.pnpId.match(/VID_([0-9a-f]{4})/i);
    if (match) {
      return match[1].toLowerCase();
    }
  }
  return '';
}

/**
 * Emits an audible warning beep (BEL + non-blocking Windows console beep)
 * when ENTRY_PRESSED arrives while zero WebSocket clients are connected.
 */
function defaultWarningBeep() {
  try {
    process.stdout.write('\x07');
  } catch (_) {
    // Ignore stdout errors so bridge stays alive 24/7.
  }

  if (process.platform !== 'win32') {
    return;
  }

  try {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', '[console]::beep(1000, 400)'],
      { stdio: 'ignore', windowsHide: true }
    );
    child.on('error', () => {});
    if (typeof child.unref === 'function') {
      child.unref();
    }
  } catch (_) {
    // Never crash the bridge if PowerShell cannot be spawned.
  }
}

/**
 * Manages the 24/7 USB Serial connection to the Arduino Nano gate controller.
 * Aligned with firmware/portal_parkir_controller/portal_parkir_controller.ino:
 *   - 115200 baud, newline-delimited ASCII protocol
 *   - Inbound : ENTRY_PRESSED, PONG
 *   - Outbound: OPEN_ENTRY, OPEN_EXIT, PING
 */
class ArduinoManager extends EventEmitter {
  /**
   * @param {object} [options]
   * @param {object} [options.config]
   * @param {() => number} [options.getActiveClientCount]
   * @param {typeof SerialPort} [options.SerialPortClass]
   * @param {typeof ReadlineParser} [options.ReadlineParserClass]
   * @param {() => void} [options.triggerWarningBeep]
   * @param {Console} [options.logger]
   */
  constructor(options = {}) {
    super();
    this.config = options.config || {};
    this.getActiveClientCount =
      typeof options.getActiveClientCount === 'function'
        ? options.getActiveClientCount
        : () => 0;
    this.SerialPortClass = options.SerialPortClass || SerialPort;
    this.ReadlineParserClass = options.ReadlineParserClass || ReadlineParser;
    this.triggerWarningBeep =
      typeof options.triggerWarningBeep === 'function'
        ? options.triggerWarningBeep
        : defaultWarningBeep;
    this.logger = options.logger || console;

    this.connected = false;
    this.activePort = null;
    this.baudRate = Number(this.config.arduinoBaudRate) > 0
      ? Number(this.config.arduinoBaudRate)
      : DEFAULT_BAUD_RATE;
    this.lastError = null;
    this.stopped = false;
    this.reconnectTimer = null;
    this.connecting = false;
    this.restartingPromise = null;
    this.port = null;
    this.parser = null;
  }

  /**
   * Updates serial configuration fields in-place (used by Electron Settings / bridge updateConfig).
   * @param {object} partialConfig
   */
  updateConfig(partialConfig) {
    if (!partialConfig || typeof partialConfig !== 'object') {
      return;
    }
    Object.assign(this.config, partialConfig);
    if (Number(this.config.arduinoBaudRate) > 0) {
      this.baudRate = Number(this.config.arduinoBaudRate);
    }
  }

  getReconnectIntervalMs() {
    const value = Number(this.config.reconnectIntervalMs);
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_RECONNECT_INTERVAL_MS;
  }

  getConfiguredPort() {
    return typeof this.config.arduinoPort === 'string' && this.config.arduinoPort.trim()
      ? this.config.arduinoPort.trim()
      : DEFAULT_CONFIGURED_PORT;
  }

  isAutoDetectEnabled() {
    return this.config.autoDetectArduino !== false;
  }

  /**
   * Returns a snapshot of the serial connection state for REST/WebSocket clients.
   */
  getStatus() {
    return {
      connected: this.connected,
      reconnecting: Boolean(this.connecting || this.restartingPromise || this.reconnectTimer),
      activePort: this.activePort,
      configuredPort: this.getConfiguredPort(),
      baudRate: this.baudRate,
      autoDetect: this.isAutoDetectEnabled(),
      lastError: this.lastError,
    };
  }

  emitStatus() {
    this.emit('status', this.getStatus());
  }

  log(level, message) {
    if (!this.logger) {
      return;
    }
    const fn =
      typeof this.logger[level] === 'function'
        ? this.logger[level]
        : typeof this.logger.log === 'function'
          ? this.logger.log
          : null;
    if (fn) {
      fn.call(this.logger, message);
    }
  }

  /**
   * Finds the configured COM port or falls back to scanning known Arduino USB-Serial VIDs.
   * @returns {Promise<string | null>}
   */
  async resolveTargetPort() {
    let ports = [];
    try {
      ports = await this.SerialPortClass.list();
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      this.lastError = `Gagal membaca daftar port serial: ${msg}`;
      this.log('warn', `[ARDUINO] ${this.lastError}`);
      return null;
    }

    if (!Array.isArray(ports) || ports.length === 0) {
      return null;
    }

    const configuredPort = this.getConfiguredPort();
    const configuredLower = configuredPort.toLowerCase();
    const exactMatch = ports.find(
      (port) => port && typeof port.path === 'string' && port.path.trim().toLowerCase() === configuredLower
    );
    if (exactMatch) {
      return exactMatch.path;
    }

    if (this.isAutoDetectEnabled()) {
      const autoDetected = ports.find((port) => {
        if (!port || typeof port.path !== 'string' || !port.path.trim()) {
          return false;
        }
        const vid = normalizeVendorId(port);
        return vid !== '' && ARDUINO_KNOWN_VIDS.includes(vid);
      });
      if (autoDetected) {
        const vid = normalizeVendorId(autoDetected);
        this.log(
          'info',
          `[ARDUINO] Port ${configuredPort} tidak ditemukan; auto-detect memilih ${autoDetected.path} (VID: ${vid}).`
        );
        return autoDetected.path;
      }
    }

    return null;
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) {
      return;
    }
    const intervalMs = this.getReconnectIntervalMs();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.stopped && !this.connected) {
        void this.connect();
      }
    }, intervalMs);

    if (typeof this.reconnectTimer.unref === 'function') {
      this.reconnectTimer.unref();
    }
  }

  /**
   * Starts the connection loop (resets stopped state before attempting connect).
   */
  async start() {
    this.stopped = false;
    return this.connect();
  }

  /**
   * Attempts to open the Arduino serial port safely. Never throws on disconnect or busy port.
   */
  async connect() {
    if (this.stopped || this.connecting || (this.connected && this.port && this.port.isOpen)) {
      return;
    }

    this.clearReconnectTimer();
    this.connecting = true;

    try {
      const previousError = this.lastError;
      this.lastError = null;
      const targetPort = await this.resolveTargetPort();

      if (this.stopped) {
        return;
      }

      if (!targetPort) {
        this.connected = false;
        this.activePort = null;
        if (!this.lastError) {
          this.lastError = `Port Arduino tidak ditemukan (${this.getConfiguredPort()}).`;
        }
        if (this.lastError !== previousError) {
          this.log('warn', `[ARDUINO] ${this.lastError} Mencoba ulang setiap ${this.getReconnectIntervalMs()} ms.`);
        }
        this.emitStatus();
        this.scheduleReconnect();
        return;
      }

      await this.openPort(targetPort);
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      this.connected = false;
      this.activePort = null;
      this.lastError = msg;
      this.log('warn', `[ARDUINO] Gagal koneksi serial: ${msg}`);
      this.emitStatus();
      this.scheduleReconnect();
    } finally {
      this.connecting = false;
    }
  }

  /**
   * Instantiates and opens a serial port with listeners attached before open().
   * @param {string} targetPort
   */
  async openPort(targetPort) {
    const port = new this.SerialPortClass({
      path: targetPort,
      baudRate: this.baudRate,
      autoOpen: false,
    });
    const parser = port.pipe(new this.ReadlineParserClass({ delimiter: '\n' }));

    this.port = port;
    this.parser = parser;

    const handleDisconnect = (reason) => {
      if (this.port !== port) {
        return;
      }
      this.port = null;
      this.parser = null;
      this.connected = false;
      this.activePort = null;
      if (reason) {
        this.lastError = reason;
      }
      try {
        if (parser && typeof parser.removeAllListeners === 'function') {
          parser.removeAllListeners('data');
        }
      } catch (_) {
        // Ignore cleanup errors.
      }
      this.emitStatus();
      if (!this.stopped) {
        this.scheduleReconnect();
      }
    };

    // Attach error/close handlers BEFORE open() so unhandled events cannot crash Node.js.
    port.on('error', (err) => {
      const msg = err && err.message ? err.message : String(err || 'Serial port error');
      this.log('warn', `[ARDUINO] Error serial pada ${targetPort}: ${msg}`);
      if (this.port === port) {
        handleDisconnect(msg);
      }
      if (port.isOpen && typeof port.close === 'function') {
        try {
          port.close(() => {});
        } catch (_) {
          // Ignore close errors after USB unplug.
        }
      }
    });

    port.on('close', () => {
      if (this.port !== port) {
        return;
      }
      const reason = this.stopped ? null : this.lastError || 'Koneksi terputus';
      if (!this.stopped) {
        this.log('warn', `[ARDUINO] Koneksi ${targetPort} terputus. Menjadwalkan reconnect...`);
      }
      handleDisconnect(reason);
    });

    port.on('open', () => {
      if (this.port !== port) {
        return;
      }
      this.connected = true;
      this.activePort = targetPort;
      this.lastError = null;
      this.log('info', `[ARDUINO] Terhubung ke ${targetPort} @ ${this.baudRate} baud.`);
      this.emitStatus();
    });

    parser.on('error', (err) => {
      const msg = err && err.message ? err.message : String(err || 'Parser error');
      this.log('warn', `[ARDUINO] Parser error pada ${targetPort}: ${msg}`);
    });

    parser.on('data', (line) => {
      if (this.port === port) {
        this.handleIncomingLine(line);
      }
    });

    await new Promise((resolve) => {
      port.open((err) => {
        if (err) {
          const msg = err.message || String(err);
          this.log('warn', `[ARDUINO] Gagal membuka ${targetPort}: ${msg}`);
          handleDisconnect(msg);
          resolve();
          return;
        }
        // Support minimal SerialPort mocks that invoke the open callback without emitting 'open'.
        if (this.port === port && !this.connected) {
          this.connected = true;
          this.activePort = targetPort;
          this.lastError = null;
          this.log('info', `[ARDUINO] Terhubung ke ${targetPort} @ ${this.baudRate} baud.`);
          this.emitStatus();
        }
        resolve();
      });
    });
  }

  playWarningBeep() {
    try {
      this.triggerWarningBeep();
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      this.log('warn', `[ARDUINO] Gagal memutar beep peringatan: ${msg}`);
    }
  }

  /**
   * Parses a single newline-delimited message from the Arduino Nano firmware.
   * @param {string | Buffer} rawLine
   */
  handleIncomingLine(rawLine) {
    const line = String(rawLine == null ? '' : rawLine).replace(/\r/g, '').trim();
    if (!line) {
      return;
    }

    if (line === 'ENTRY_PRESSED') {
      let clientCount = 0;
      try {
        const count = Number(this.getActiveClientCount());
        clientCount = Number.isFinite(count) && count > 0 ? count : 0;
      } catch (_) {
        clientCount = 0;
      }

      const timestamp = new Date().toISOString();
      if (clientCount >= 1) {
        this.log('info', `[ARDUINO] ENTRY_PRESSED diterima (${clientCount} klien WebSocket aktif).`);
        this.emit('entry_pressed', {
          type: 'ENTRY_PRESSED',
          timestamp,
        });
      } else {
        const message =
          '[WARN] Tombol ENTRY_PRESSED ditekan saat 0 klien WebSocket aktif — portal TIDAK dibuka!';
        this.log('warn', message);
        this.emit('warning', {
          type: 'ENTRY_IGNORED_NO_CLIENT',
          message,
          timestamp,
        });
        this.playWarningBeep();
      }
      return;
    }

    if (line === 'PONG') {
      this.emit('pong', {
        type: 'PONG',
        timestamp: new Date().toISOString(),
      });
    }
  }

  /**
   * Sends a single-line serial command (e.g. OPEN_ENTRY, OPEN_EXIT, PING) followed by \n and drain().
   * @param {string} command
   * @returns {Promise<{ ok: true, command: string, port: string | null }>}
   */
  async sendCommand(command) {
    if (typeof command !== 'string' || !command.trim()) {
      throw new Error('Perintah serial Arduino tidak boleh kosong.');
    }
    const cleanCommand = command.trim();
    if (/[\r\n]/.test(cleanCommand)) {
      throw new Error('Perintah serial Arduino tidak boleh mengandung karakter baris baru.');
    }

    if (!this.connected || !this.port || !this.port.isOpen) {
      throw new Error(`Arduino belum terhubung (${this.getConfiguredPort()}).`);
    }

    const port = this.port;
    const activePort = this.activePort;

    await new Promise((resolve, reject) => {
      try {
        port.write(`${cleanCommand}\n`, (writeErr) => {
          if (writeErr) {
            reject(
              new Error(
                `Gagal menulis perintah '${cleanCommand}' ke Arduino: ${writeErr.message || writeErr}`
              )
            );
            return;
          }

          if (typeof port.drain !== 'function') {
            resolve();
            return;
          }

          port.drain((drainErr) => {
            if (drainErr) {
              reject(
                new Error(
                  `Gagal menyelesaikan drain perintah '${cleanCommand}': ${drainErr.message || drainErr}`
                )
              );
              return;
            }
            resolve();
          });
        });
      } catch (err) {
        reject(
          new Error(`Gagal mengirim perintah '${cleanCommand}' ke Arduino: ${err.message || err}`)
        );
      }
    });

    return {
      ok: true,
      command: cleanCommand,
      port: activePort,
    };
  }

  /**
   * Emergency restart: force-closes any active/hung COM handle, waits delayMs (default 1500 ms)
   * so Windows USB-Serial drivers release the port cleanly, then re-scans and reconnects
   * without leaving duplicate listeners behind.
   *
   * @param {{ delayMs?: number }} [options]
   * @returns {Promise<ReturnType<ArduinoManager['getStatus']>>}
   */
  async restart(options = {}) {
    if (this.restartingPromise) {
      return this.restartingPromise;
    }

    const rawDelay = Number(options && options.delayMs);
    const delayMs = Number.isFinite(rawDelay) && rawDelay >= 0 ? Math.round(rawDelay) : 1500;

    this.restartingPromise = (async () => {
      this.stopped = true;
      this.clearReconnectTimer();

      const oldPort = this.port;
      const oldParser = this.parser;
      this.port = null;
      this.parser = null;
      this.connected = false;
      this.activePort = null;
      this.lastError = 'Menyambung ulang...';

      // Detach all listeners on old parser & port so zero duplicate events can fire
      try {
        if (oldParser && typeof oldParser.removeAllListeners === 'function') {
          oldParser.removeAllListeners('data');
          oldParser.removeAllListeners('error');
        }
      } catch (_) {
        // Ignore cleanup errors.
      }
      try {
        if (oldPort && typeof oldPort.removeAllListeners === 'function') {
          oldPort.removeAllListeners('open');
          oldPort.removeAllListeners('close');
          oldPort.removeAllListeners('error');
          // Attach no-op error handler so late close/error on detached handle never crashes Node.js
          oldPort.on('error', () => {});
        }
      } catch (_) {
        // Ignore cleanup errors.
      }

      if (oldPort && typeof oldPort.close === 'function') {
        await new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            resolve();
          };
          const safetyTimer = setTimeout(finish, 1000);
          if (typeof safetyTimer.unref === 'function') {
            safetyTimer.unref();
          }
          try {
            if (oldPort.isOpen) {
              oldPort.close(() => {
                clearTimeout(safetyTimer);
                finish();
              });
            } else {
              clearTimeout(safetyTimer);
              finish();
            }
          } catch (_) {
            clearTimeout(safetyTimer);
            finish();
          }
        });
      }

      this.emitStatus();

      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      this.stopped = false;
      await this.connect();
      return this.getStatus();
    })().finally(() => {
      this.restartingPromise = null;
      this.emitStatus();
    });

    return this.restartingPromise;
  }

  /**
   * Stops reconnect timers and closes the active serial port cleanly.
   */
  async stop() {
    this.stopped = true;
    this.clearReconnectTimer();

    const port = this.port;
    const parser = this.parser;
    this.port = null;
    this.parser = null;
    this.connected = false;
    this.activePort = null;

    try {
      if (parser && typeof parser.removeAllListeners === 'function') {
        parser.removeAllListeners('data');
      }
    } catch (_) {
      // Ignore cleanup errors.
    }

    if (port && port.isOpen && typeof port.close === 'function') {
      await new Promise((resolve) => {
        try {
          port.close(() => resolve());
        } catch (_) {
          resolve();
        }
      });
    }

    this.emitStatus();
  }
}

/**
 * Lists available serial ports safely without throwing.
 * @param {typeof SerialPort} [SerialPortClass]
 * @returns {Promise<Array<{ path: string, manufacturer: string, vendorId: string, productId: string, friendlyName: string }>>}
 */
async function listSerialPorts(SerialPortClass = SerialPort) {
  try {
    const ports = await SerialPortClass.list();
    if (!Array.isArray(ports)) {
      return [];
    }
    return ports
      .filter((port) => port && typeof port.path === 'string' && port.path.trim() !== '')
      .map((port) => ({
        path: String(port.path).trim(),
        manufacturer: String(port.manufacturer || '').trim(),
        vendorId: normalizeVendorId(port),
        productId: port.productId != null ? String(port.productId).trim().toLowerCase() : '',
        friendlyName: String(port.friendlyName || port.pnpId || '').trim(),
      }));
  } catch (_) {
    return [];
  }
}

module.exports = {
  ArduinoManager,
  ARDUINO_KNOWN_VIDS,
  listSerialPorts,
};
