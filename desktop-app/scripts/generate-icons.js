'use strict';

const fs = require('fs');
const path = require('path');
const { createAppIconPng, wrapPngAsIco } = require('../src/iconGenerator');

const assetsDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

const pngBuffer = createAppIconPng(256);
const icoBuffer = wrapPngAsIco(pngBuffer);

const pngPath = path.join(assetsDir, 'icon.png');
const icoPath = path.join(assetsDir, 'icon.ico');

fs.writeFileSync(pngPath, pngBuffer);
fs.writeFileSync(icoPath, icoBuffer);

console.log(`[ICONS] Generated ${pngPath} (${pngBuffer.length} bytes) & ${icoPath} (${icoBuffer.length} bytes)`);
