'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_PIN = '123456';
const DEFAULT_TARGET_URL = 'https://nomor-parkir.pages.dev';

const DEFAULT_DESKTOP_CONFIG = Object.freeze({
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
  targetUrl: DEFAULT_TARGET_URL,
  autoStart: true,
});

/**
 * Generates a random hex salt for offline PIN hashing.
 * @returns {string}
 */
function generatePinSalt() {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Computes SHA-256 salted hash for the supervisor PIN (100% offline).
 * @param {string} pin
 * @param {string} salt
 * @returns {string}
 */
function hashPin(pin, salt) {
  return crypto
    .createHash('sha256')
    .update(`${String(salt)}:${String(pin)}`)
    .digest('hex');
}

/**
 * Verifies a candidate PIN against stored pinHash + pinSalt using timing-safe comparison.
 * @param {string} candidatePin
 * @param {{ pinHash?: string, pinSalt?: string }} config
 * @returns {boolean}
 */
function verifyPin(candidatePin, config) {
  if (typeof candidatePin !== 'string' || !candidatePin.trim()) {
    return false;
  }
  if (!config || typeof config.pinHash !== 'string' || typeof config.pinSalt !== 'string') {
    return false;
  }
  const expected = Buffer.from(config.pinHash, 'hex');
  const actual = Buffer.from(hashPin(candidatePin.trim(), config.pinSalt), 'hex');
  if (expected.length === 0 || expected.length !== actual.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, actual);
}

/**
 * Normalizes and validates target URL (must be http:// or https://).
 * @param {unknown} rawUrl
 * @returns {string}
 */
function normalizeTargetUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return DEFAULT_TARGET_URL;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_TARGET_URL;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return DEFAULT_TARGET_URL;
  }
}

/**
 * Atomically writes JSON config to disk (temp file + rename).
 * @param {string} configPath
 * @param {object} data
 */
function writeJsonAtomic(configPath, data) {
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(configPath);
  const tmpPath = path.join(dir, `.${base}.tmp-${process.pid}-${Date.now()}`);
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  try {
    fs.renameSync(tmpPath, configPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }
}

/**
 * Loads desktop configuration from configPath, creating defaults + hashed default PIN ('123456') if absent.
 * @param {string} configPath
 * @returns {object}
 */
function loadDesktopConfig(configPath) {
  let fileData = {};
  let needsWrite = false;

  if (fs.existsSync(configPath)) {
    try {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        fileData = parsed;
      } else {
        needsWrite = true;
      }
    } catch {
      needsWrite = true;
    }
  } else {
    needsWrite = true;
  }

  const merged = {
    ...DEFAULT_DESKTOP_CONFIG,
    ...fileData,
  };
  merged.targetUrl = normalizeTargetUrl(merged.targetUrl);
  merged.autoStart = Boolean(merged.autoStart);

  if (
    typeof merged.pinSalt !== 'string' ||
    !merged.pinSalt.trim() ||
    typeof merged.pinHash !== 'string' ||
    !merged.pinHash.trim()
  ) {
    const salt = generatePinSalt();
    merged.pinSalt = salt;
    merged.pinHash = hashPin(DEFAULT_PIN, salt);
    needsWrite = true;
  }

  if (needsWrite) {
    writeJsonAtomic(configPath, merged);
  }

  return merged;
}

/**
 * Saves partial desktop configuration merged with the latest config on disk.
 * @param {string} configPath
 * @param {object} partialUpdate
 * @returns {object}
 */
function saveDesktopConfig(configPath, partialUpdate = {}) {
  const current = loadDesktopConfig(configPath);
  const next = {
    ...current,
    ...(partialUpdate && typeof partialUpdate === 'object' ? partialUpdate : {}),
  };
  next.targetUrl = normalizeTargetUrl(next.targetUrl);
  next.autoStart = Boolean(next.autoStart);
  writeJsonAtomic(configPath, next);
  return next;
}

/**
 * Changes the supervisor PIN after verifying oldPin. Validates newPin (4-12 digits).
 * @param {string} configPath
 * @param {string} oldPin
 * @param {string} newPin
 * @returns {{ ok: true }}
 */
function changeSupervisorPin(configPath, oldPin, newPin) {
  const current = loadDesktopConfig(configPath);
  if (!verifyPin(oldPin, current)) {
    throw new Error('PIN lama tidak sesuai.');
  }

  const cleanNew = typeof newPin === 'string' ? newPin.trim() : '';
  if (!/^\d{4,12}$/.test(cleanNew)) {
    throw new Error('PIN baru harus berupa 4 hingga 12 digit angka.');
  }

  const newSalt = generatePinSalt();
  const newHash = hashPin(cleanNew, newSalt);
  saveDesktopConfig(configPath, {
    pinSalt: newSalt,
    pinHash: newHash,
  });

  return { ok: true };
}

module.exports = {
  DEFAULT_PIN,
  DEFAULT_TARGET_URL,
  DEFAULT_DESKTOP_CONFIG,
  generatePinSalt,
  hashPin,
  verifyPin,
  normalizeTargetUrl,
  loadDesktopConfig,
  saveDesktopConfig,
  changeSupervisorPin,
};
