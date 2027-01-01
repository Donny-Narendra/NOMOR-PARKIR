'use strict';

const path = require('path');
const { BrowserWindow } = require('electron');

const MODAL_PRELOAD_PATH = path.join(__dirname, 'ui', 'modal-preload.js');
const PIN_MODAL_HTML = path.join(__dirname, 'ui', 'pin-modal.html');
const SETTINGS_MODAL_HTML = path.join(__dirname, 'ui', 'settings-modal.html');

/**
 * Manages custom Electron UI modal windows (PIN exit & Local Settings)
 * without ever using window.alert, window.confirm, or window.prompt.
 */
class ModalWindowsManager {
  /**
   * @param {{ iconPath?: string }} [options]
   */
  constructor(options = {}) {
    this.iconPath = options.iconPath;
    this.pinWindow = null;
    this.settingsWindow = null;
  }

  openPinExitModal() {
    if (this.pinWindow && !this.pinWindow.isDestroyed()) {
      this.pinWindow.show();
      this.pinWindow.focus();
      return this.pinWindow;
    }

    const win = new BrowserWindow({
      width: 440,
      height: 310,
      resizable: false,
      minimizable: false,
      maximizable: false,
      alwaysOnTop: true,
      autoHideMenuBar: true,
      backgroundColor: '#0f172a',
      icon: this.iconPath,
      title: 'Konfirmasi Keluar — NOMOR-PARKIR Desktop',
      webPreferences: {
        preload: MODAL_PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    win.setMenuBarVisibility(false);
    win.loadFile(PIN_MODAL_HTML);
    win.on('closed', () => {
      if (this.pinWindow === win) {
        this.pinWindow = null;
      }
    });

    this.pinWindow = win;
    return win;
  }

  openSettingsModal() {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.show();
      this.settingsWindow.focus();
      return this.settingsWindow;
    }

    const win = new BrowserWindow({
      width: 760,
      height: 760,
      minWidth: 640,
      minHeight: 560,
      alwaysOnTop: false,
      autoHideMenuBar: true,
      backgroundColor: '#0f172a',
      icon: this.iconPath,
      title: 'Pengaturan Lokal & PIN — NOMOR-PARKIR Desktop',
      webPreferences: {
        preload: MODAL_PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    win.setMenuBarVisibility(false);
    win.loadFile(SETTINGS_MODAL_HTML);
    win.on('closed', () => {
      if (this.settingsWindow === win) {
        this.settingsWindow = null;
      }
    });

    this.settingsWindow = win;
    return win;
  }

  broadcastStatus(statusSnapshot) {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      try {
        this.settingsWindow.webContents.send('desktop:status-update', statusSnapshot);
      } catch {
        // Ignore if window is closing
      }
    }
  }

  closeAll() {
    if (this.pinWindow && !this.pinWindow.isDestroyed()) {
      this.pinWindow.destroy();
    }
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.destroy();
    }
    this.pinWindow = null;
    this.settingsWindow = null;
  }
}

module.exports = {
  ModalWindowsManager,
};
