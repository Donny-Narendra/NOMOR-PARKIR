'use strict';

const { Menu, Tray, nativeImage } = require('electron');
const { createTrayIconPng } = require('./iconGenerator');

function getPrinterStatusLabel(printer) {
  if (!printer || typeof printer !== 'object') {
    return 'Printer: Belum Dikonfigurasi';
  }
  const mode = String(printer.mode || '').toLowerCase();
  if (mode === 'usb') {
    const name = String(printer.usbPrinterName || '').trim();
    if (!name) {
      return 'Printer: USB - Belum Dikonfigurasi';
    }
    return `Printer: ${name} (USB) - Siap`;
  }
  if (mode === 'lan') {
    const host = String(printer.lanPrinterHost || '').trim();
    const port = Number(printer.lanPrinterPort) || 9100;
    if (!host) {
      return 'Printer: LAN - Belum Dikonfigurasi';
    }
    return `Printer: ${host}:${port} (LAN) - Siap`;
  }
  if (mode === 'simulator') {
    const host = String(printer.simulatorHost || '127.0.0.1').trim();
    const port = Number(printer.simulatorPort) || 9100;
    return `Printer: Simulator (${host}:${port}) - Siap`;
  }
  return 'Printer: Belum Dikonfigurasi';
}

function getArduinoStatusLabel(arduino) {
  if (!arduino || typeof arduino !== 'object') {
    return 'Arduino: Terputus';
  }
  if (arduino.connected) {
    const port = arduino.activePort || arduino.configuredPort || 'COM';
    return `Arduino: ${port} (Terhubung)`;
  }
  if (arduino.reconnecting) {
    return 'Arduino: Menyambung ulang...';
  }
  return 'Arduino: Terputus';
}

/**
 * Manages the dynamic System Tray icon & context menu for NOMOR-PARKIR Desktop.
 */
class TrayManager {
  /**
   * @param {{
   *   onShowWindow: () => void,
   *   onRestartArduino: () => void,
   *   onOpenSettings: () => void,
   *   onRequestQuit: () => void,
   * }} callbacks
   */
  constructor(callbacks) {
    this.callbacks = callbacks;
    this.icons = {
      green: nativeImage.createFromBuffer(createTrayIconPng('green')),
      orange: nativeImage.createFromBuffer(createTrayIconPng('orange')),
      red: nativeImage.createFromBuffer(createTrayIconPng('red')),
    };

    this.state = {
      bridgeOk: false,
      bridgePort: 3001,
      bridgeError: 'Memulai...',
      arduino: null,
      printer: null,
    };

    this.tray = new Tray(this.icons.orange);
    this.tray.setToolTip('NOMOR-PARKIR Desktop');

    this.tray.on('click', () => {
      this.callbacks.onShowWindow();
    });
    this.tray.on('double-click', () => {
      this.callbacks.onShowWindow();
    });

    this.render();
  }

  /**
   * Updates live bridge/Arduino/printer status and refreshes tray icon + menu.
   * @param {object} nextState
   */
  update(nextState) {
    if (!this.tray || this.tray.isDestroyed()) {
      return;
    }
    this.state = {
      ...this.state,
      ...nextState,
    };
    this.render();
  }

  getIconColor() {
    if (!this.state.bridgeOk) {
      return 'red';
    }
    if (this.state.arduino && this.state.arduino.connected) {
      return 'green';
    }
    return 'orange';
  }

  render() {
    if (!this.tray || this.tray.isDestroyed()) {
      return;
    }

    const color = this.getIconColor();
    this.tray.setImage(this.icons[color]);

    const bridgeLabel = this.state.bridgeOk
      ? `Bridge: Aktif (127.0.0.1:${this.state.bridgePort || 3001})`
      : `Bridge: Error${this.state.bridgeError ? ` (${this.state.bridgeError})` : ''}`;
    const arduinoLabel = getArduinoStatusLabel(this.state.arduino);
    const printerLabel = getPrinterStatusLabel(this.state.printer);

    this.tray.setToolTip(
      `NOMOR-PARKIR Desktop\n${bridgeLabel}\n${arduinoLabel}\n${printerLabel}`
    );

    const menu = Menu.buildFromTemplate([
      { label: bridgeLabel, enabled: false },
      { label: arduinoLabel, enabled: false },
      { label: printerLabel, enabled: false },
      { type: 'separator' },
      {
        label: 'Tampilkan Jendela',
        click: () => this.callbacks.onShowWindow(),
      },
      {
        label: 'Restart Koneksi Arduino',
        click: () => this.callbacks.onRestartArduino(),
      },
      {
        label: 'Pengaturan Lokal & PIN',
        click: () => this.callbacks.onOpenSettings(),
      },
      { type: 'separator' },
      {
        label: 'Keluar Aplikasi (PIN)',
        click: () => this.callbacks.onRequestQuit(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  /**
   * Displays a native Windows tray balloon notification (used on first minimize to tray or Arduino restart).
   * @param {string} title
   * @param {string} content
   */
  showBalloon(title, content) {
    if (!this.tray || this.tray.isDestroyed()) {
      return;
    }
    if (typeof this.tray.displayBalloon === 'function') {
      try {
        this.tray.displayBalloon({
          icon: this.icons[this.getIconColor()],
          title,
          content,
        });
      } catch {
        // Ignore balloon errors on unsupported OS shells
      }
    }
  }

  destroy() {
    if (this.tray && !this.tray.isDestroyed()) {
      this.tray.destroy();
    }
    this.tray = null;
  }
}

module.exports = {
  TrayManager,
  getPrinterStatusLabel,
  getArduinoStatusLabel,
};
