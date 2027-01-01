'use strict';

const { contextBridge } = require('electron');
const pkg = require('../package.json');

contextBridge.exposeInMainWorld(
  'nomorParkirDesktop',
  Object.freeze({
    isDesktop: true,
    version: String(pkg.version || '1.0.0'),
    bridgeUrl: 'http://127.0.0.1:3001',
  })
);
