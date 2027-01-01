'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopModalApi', {
  // PIN exit modal
  verifyPinAndQuit: (pin) => ipcRenderer.invoke('pin:verify-and-quit', pin),
  closeCurrentModal: () => ipcRenderer.invoke('modal:close-current'),

  // Local settings modal
  getSettingsState: () => ipcRenderer.invoke('settings:get-state'),
  saveSettings: (payload) => ipcRenderer.invoke('settings:save', payload),
  listUsbPrinters: () => ipcRenderer.invoke('settings:list-usb-printers'),
  listSerialPorts: () => ipcRenderer.invoke('settings:list-serial-ports'),
  testPrint: () => ipcRenderer.invoke('settings:test-print'),
  restartArduino: () => ipcRenderer.invoke('settings:restart-arduino'),
  clearOriginCache: () => ipcRenderer.invoke('settings:clear-cache'),
  changePin: (payload) => ipcRenderer.invoke('settings:change-pin', payload),
  onStatusUpdate: (callback) => {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('desktop:status-update', handler);
    return () => ipcRenderer.removeListener('desktop:status-update', handler);
  },
});
