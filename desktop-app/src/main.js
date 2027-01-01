'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, net, session } = require('electron');

const {
  loadDesktopConfig,
  saveDesktopConfig,
  verifyPin,
  changeSupervisorPin,
  normalizeTargetUrl,
} = require('./configStore');
const { createOriginCacheHandler, clearOriginCache } = require('./originCache');
const { TrayManager } = require('./trayManager');
const { ModalWindowsManager } = require('./modalWindows');

/**
 * Resolves hardware-bridge modules directly without duplicating code:
 * - Packaged (app.asar): resources/app.asar/hardware-bridge/<relPath>
 * - Development: ../hardware-bridge/<relPath>
 * @param {string} relPath
 * @returns {string}
 */
function resolveHardwareBridgePath(relPath) {
  const packagedPath = path.join(__dirname, '..', 'hardware-bridge', relPath);
  if (fs.existsSync(packagedPath)) {
    return packagedPath;
  }
  return path.join(__dirname, '..', '..', 'hardware-bridge', relPath);
}

const { createBridgeServer } = require(resolveHardwareBridgePath('src/bridge.js'));
const { listWindowsPrinters, printTicket } = require(resolveHardwareBridgePath('src/printers/index.js'));
const { listSerialPorts } = require(resolveHardwareBridgePath('src/arduino.js'));

// 1. Single-Instance Lock FIRST — prevents COM port conflicts if user clicks desktop icon twice
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
  process.exit(0);
}

// 2. Anti-Throttling switches BEFORE app.whenReady() so arcade button works even when minimized to tray
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

let mainWindow = null;
let bridgeServer = null;
let trayManager = null;
let modalWindows = null;
let isAuthorizedQuit = false;
let isShuttingDown = false;
let hasShownTrayMinimizeBalloon = false;

let configPath = '';
let cacheDir = '';
let desktopConfig = null;
let latestDesktopStatus = {
  bridgeOk: false,
  bridgePort: 3001,
  bridgeError: 'Memulai...',
  arduino: null,
  printer: null,
};

function getTargetOrigin() {
  try {
    return new URL(desktopConfig.targetUrl).origin;
  } catch {
    return 'https://nomor-parkir.pages.dev';
  }
}

function getAppIconPath() {
  const pngPath = path.join(__dirname, '..', 'assets', 'icon.png');
  const icoPath = path.join(__dirname, '..', 'assets', 'icon.ico');
  if (fs.existsSync(icoPath)) return icoPath;
  if (fs.existsSync(pngPath)) return pngPath;
  return undefined;
}

function applyAutoStartSetting(enabled) {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return;
  }
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
    });
  } catch (err) {
    console.warn('[DESKTOP] Gagal mengatur auto-start Windows:', err && err.message ? err.message : err);
  }
}

function showAndFocusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function updateLiveStatus(partial) {
  latestDesktopStatus = {
    ...latestDesktopStatus,
    ...partial,
  };
  if (trayManager) {
    trayManager.update(latestDesktopStatus);
  }
  if (modalWindows) {
    modalWindows.broadcastStatus(latestDesktopStatus);
  }
}

async function restartArduinoConnection() {
  if (!bridgeServer) {
    return { ok: false, error: 'Local Hardware Bridge belum aktif.', status: latestDesktopStatus };
  }
  try {
    updateLiveStatus({
      arduino: {
        ...(latestDesktopStatus.arduino || {}),
        connected: false,
        reconnecting: true,
        lastError: 'Menyambung ulang...',
      },
    });
    const bridgeStatus = await bridgeServer.restartArduino({ delayMs: 1500 });
    updateLiveStatus({
      bridgeOk: true,
      bridgePort: bridgeStatus.bridge ? bridgeStatus.bridge.port : desktopConfig.bridgePort,
      bridgeError: null,
      arduino: bridgeStatus.arduino,
      printer: bridgeStatus.printer,
    });
    const ard = bridgeStatus.arduino;
    const msg =
      ard && ard.connected
        ? `Arduino tersambung kembali di ${ard.activePort || ard.configuredPort}.`
        : 'Port serial telah di-reset. Menunggu Arduino terdeteksi...';
    if (trayManager) {
      trayManager.showBalloon('Restart Koneksi Arduino', msg);
    }
    return { ok: true, message: msg, status: latestDesktopStatus };
  } catch (err) {
    const errMsg = err && err.message ? err.message : String(err);
    return { ok: false, error: errMsg, status: latestDesktopStatus };
  }
}

async function gracefulShutdown() {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  isAuthorizedQuit = true;

  if (modalWindows) {
    modalWindows.closeAll();
  }

  if (bridgeServer) {
    try {
      await bridgeServer.stop();
    } catch (err) {
      console.warn('[DESKTOP] Error saat menghentikan bridge:', err && err.message ? err.message : err);
    }
    bridgeServer = null;
  }

  if (trayManager) {
    trayManager.destroy();
    trayManager = null;
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.destroy();
    mainWindow = null;
  }

  app.quit();
}

async function startEmbeddedBridge() {
  const targetOrigin = getTargetOrigin();
  bridgeServer = createBridgeServer({
    configPath,
    extraAllowedOrigins: [targetOrigin],
    onStatusChange: (status) => {
      updateLiveStatus({
        bridgeOk: true,
        bridgePort: status && status.bridge ? status.bridge.port : desktopConfig.bridgePort,
        bridgeError: null,
        arduino: status ? status.arduino : null,
        printer: status ? status.printer : null,
      });
    },
  });

  try {
    const addr = await bridgeServer.start();
    const initialStatus = bridgeServer.getStatus();
    updateLiveStatus({
      bridgeOk: true,
      bridgePort: addr && addr.port ? addr.port : desktopConfig.bridgePort,
      bridgeError: null,
      arduino: initialStatus.arduino,
      printer: initialStatus.printer,
    });
  } catch (err) {
    const errMsg = err && err.message ? err.message : String(err);
    console.error('[DESKTOP] Gagal menjalankan embedded hardware-bridge:', errMsg);
    updateLiveStatus({
      bridgeOk: false,
      bridgeError: errMsg,
    });
  }
}

function registerSingleOriginCache() {
  const handler = createOriginCacheHandler({
    cacheDir,
    getTargetOrigin,
    fetchFn: (req, init) => net.fetch(req, init),
    timeoutMs: 4000,
  });
  session.defaultSession.protocol.handle('https', handler);
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    kiosk: false,
    autoHideMenuBar: true,
    icon: getAppIconPath(),
    title: 'NOMOR-PARKIR Desktop',
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  win.setMenuBarVisibility(false);

  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });

  // Intercept X (close) -> Minimize to System Tray unless authorized via PIN
  win.on('close', (event) => {
    if (isAuthorizedQuit) {
      return;
    }
    event.preventDefault();
    win.hide();
    if (!hasShownTrayMinimizeBalloon && trayManager) {
      hasShownTrayMinimizeBalloon = true;
      trayManager.showBalloon(
        'NOMOR-PARKIR Desktop Tetap Aktif',
        'Aplikasi berjalan di latar belakang (System Tray) agar tombol arcade & printer thermal tetap aktif.'
      );
    }
  });

  win.loadURL(desktopConfig.targetUrl);
  mainWindow = win;
}

function registerIpcHandlers() {
  ipcMain.handle('modal:close-current', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) {
      win.close();
    }
    return { ok: true };
  });

  ipcMain.handle('pin:verify-and-quit', async (_event, candidatePin) => {
    const current = loadDesktopConfig(configPath);
    if (!verifyPin(String(candidatePin || ''), current)) {
      return { ok: false, error: 'PIN salah. Aplikasi tidak ditutup.' };
    }
    setImmediate(() => {
      void gracefulShutdown();
    });
    return { ok: true };
  });

  ipcMain.handle('settings:get-state', () => {
    desktopConfig = loadDesktopConfig(configPath);
    const { pinHash, pinSalt, ...safeConfig } = desktopConfig;
    return {
      configPath,
      config: safeConfig,
      status: latestDesktopStatus,
    };
  });

  ipcMain.handle('settings:save', async (_event, payload) => {
    try {
      const prevTargetUrl = desktopConfig.targetUrl;
      const nextTargetUrl = normalizeTargetUrl(payload.targetUrl);
      const nextAutoStart = Boolean(payload.autoStart);

      const bridgeFields = {
        printerMode: String(payload.printerMode || 'usb').trim().toLowerCase(),
        usbPrinterName: String(payload.usbPrinterName || '').trim(),
        lanPrinterHost: String(payload.lanPrinterHost || '192.168.1.200').trim(),
        lanPrinterPort: Math.max(1, Math.min(65535, Number(payload.lanPrinterPort) || 9100)),
        siteName: String(payload.siteName || 'PARKIR WISATA').trim(),
        arduinoPort: String(payload.arduinoPort || 'COM3').trim(),
        arduinoBaudRate: Number(payload.arduinoBaudRate) || 115200,
        autoDetectArduino: Boolean(payload.autoDetectArduino),
      };

      desktopConfig = saveDesktopConfig(configPath, {
        ...bridgeFields,
        targetUrl: nextTargetUrl,
        autoStart: nextAutoStart,
      });

      applyAutoStartSetting(nextAutoStart);

      if (bridgeServer) {
        const bridgeStatus = await bridgeServer.updateConfig(bridgeFields);
        updateLiveStatus({
          bridgeOk: true,
          bridgePort: bridgeStatus.bridge ? bridgeStatus.bridge.port : desktopConfig.bridgePort,
          bridgeError: null,
          arduino: bridgeStatus.arduino,
          printer: bridgeStatus.printer,
        });
      }

      if (nextTargetUrl !== prevTargetUrl && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(nextTargetUrl);
      }

      return {
        ok: true,
        message: 'Pengaturan lokal berhasil disimpan.',
        status: latestDesktopStatus,
      };
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : String(err),
      };
    }
  });

  ipcMain.handle('settings:list-usb-printers', async () => {
    try {
      const printers = await listWindowsPrinters();
      return { ok: true, printers };
    } catch (err) {
      return { ok: false, printers: [], error: err && err.message ? err.message : String(err) };
    }
  });

  ipcMain.handle('settings:list-serial-ports', async () => {
    const ports = await listSerialPorts();
    return { ok: true, ports };
  });

  ipcMain.handle('settings:test-print', async () => {
    try {
      const cfg = loadDesktopConfig(configPath);
      const res = await printTicket(
        {
          ticket_number: '119999',
          site_name: cfg.siteName || 'PARKIR WISATA',
          vehicle_name: 'Ditentukan di Keluar',
          rate_text: 'KARCIS UJI DESKTOP (QR 6 DIGIT)',
          lost_ticket_fine: cfg.lostTicketFine || 0,
        },
        cfg
      );
      return {
        ok: true,
        message: `Tes cetak sukses (${res.mode.toUpperCase()}: ${res.target}, ${res.bytesSent} byte).`,
      };
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : String(err),
      };
    }
  });

  ipcMain.handle('settings:restart-arduino', async () => {
    return restartArduinoConnection();
  });

  ipcMain.handle('settings:clear-cache', async () => {
    try {
      await clearOriginCache(cacheDir);
      return { ok: true, message: 'Offline cache berhasil dibersihkan.' };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  });

  ipcMain.handle('settings:change-pin', (_event, payload) => {
    try {
      changeSupervisorPin(
        configPath,
        payload && typeof payload.oldPin === 'string' ? payload.oldPin : '',
        payload && typeof payload.newPin === 'string' ? payload.newPin : ''
      );
      desktopConfig = loadDesktopConfig(configPath);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  });
}

// Focus existing window when user clicks desktop icon a second time
app.on('second-instance', () => {
  showAndFocusMainWindow();
});

app.on('before-quit', (event) => {
  if (!isAuthorizedQuit) {
    event.preventDefault();
    if (modalWindows) {
      modalWindows.openPinExitModal();
    }
  }
});

// Prevent app from quitting when windows are hidden to tray
app.on('window-all-closed', (event) => {
  if (!isAuthorizedQuit) {
    event.preventDefault();
  }
});

// Allow clean shutdown on OS/installer termination signals
process.on('SIGINT', () => {
  void gracefulShutdown();
});
process.on('SIGTERM', () => {
  void gracefulShutdown();
});

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData');
  configPath = path.join(userDataDir, 'config.json');
  cacheDir = path.join(userDataDir, 'origin-cache');
  desktopConfig = loadDesktopConfig(configPath);

  applyAutoStartSetting(desktopConfig.autoStart);
  registerSingleOriginCache();

  modalWindows = new ModalWindowsManager({ iconPath: getAppIconPath() });
  trayManager = new TrayManager({
    onShowWindow: () => showAndFocusMainWindow(),
    onRestartArduino: () => {
      void restartArduinoConnection();
    },
    onOpenSettings: () => modalWindows.openSettingsModal(),
    onRequestQuit: () => modalWindows.openPinExitModal(),
  });

  registerIpcHandlers();
  await startEmbeddedBridge();
  createMainWindow();
});
