'use strict';

const zlib = require('zlib');

// Precomputed CRC32 table for PNG chunks
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Encodes an RGBA pixel buffer (width * height * 4) into a valid PNG Buffer.
 * @param {number} width
 * @param {number} height
 * @param {Buffer} rgba
 * @returns {Buffer}
 */
function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter type 0 (None)
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Wraps a 256x256 PNG buffer into a valid Windows ICO file (Vista+ PNG-in-ICO format).
 * @param {Buffer} pngBuffer
 * @returns {Buffer}
 */
function wrapPngAsIco(pngBuffer) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(1, 4); // count = 1 image

  const entry = Buffer.alloc(16);
  entry[0] = 0; // width 0 means 256px
  entry[1] = 0; // height 0 means 256px
  entry[2] = 0; // color palette
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(pngBuffer.length, 8); // image size
  entry.writeUInt32LE(22, 12); // offset (6 + 16)

  return Buffer.concat([header, entry, pngBuffer]);
}

function setPixel(rgba, width, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= width || y >= width) {
    return;
  }
  const idx = (y * width + x) * 4;
  rgba[idx] = r;
  rgba[idx + 1] = g;
  rgba[idx + 2] = b;
  rgba[idx + 3] = a;
}

function isInsideRoundedRect(x, y, size, radius) {
  if (x < 0 || y < 0 || x >= size || y >= size) return false;
  const rx = Math.max(radius - x, 0, x - (size - 1 - radius));
  const ry = Math.max(radius - y, 0, y - (size - 1 - radius));
  return rx * rx + ry * ry <= radius * radius;
}

/**
 * Checks whether normalized coordinates (nx, ny in [0, 1]) lie inside the bold letter 'P'.
 */
function isInsideLetterP(nx, ny) {
  // Vertical stem
  if (nx >= 0.32 && nx <= 0.44 && ny >= 0.22 && ny <= 0.78) {
    return true;
  }
  // Top horizontal bar & bottom bowl bar
  if (nx >= 0.32 && nx <= 0.56 && ny >= 0.22 && ny <= 0.33) {
    return true;
  }
  if (nx >= 0.32 && nx <= 0.56 && ny >= 0.48 && ny <= 0.59) {
    return true;
  }
  // Rounded right bowl centered at (0.56, 0.405)
  const cx = 0.56;
  const cy = 0.405;
  const dx = nx - cx;
  const dy = ny - cy;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (nx >= cx && dist <= 0.185 && dist >= 0.075) {
    return true;
  }
  return false;
}

/**
 * Generates the main NOMOR-PARKIR blue rounded badge icon (256x256 PNG).
 * @param {number} [size=256]
 * @returns {Buffer}
 */
function createAppIconPng(size = 256) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = Math.round(size * 0.19);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isInsideRoundedRect(x, y, size, radius)) {
        continue;
      }
      const nx = x / size;
      const ny = y / size;
      if (isInsideLetterP(nx, ny)) {
        setPixel(rgba, size, x, y, 255, 255, 255, 255);
      } else {
        // Subtle vertical blue gradient (#2563EB -> #1D4ED8)
        const r = Math.round(37 - ny * 8);
        const g = Math.round(99 - ny * 21);
        const b = Math.round(235 - ny * 19);
        setPixel(rgba, size, x, y, r, g, b, 255);
      }
    }
  }

  return encodePng(size, size, rgba);
}

const TRAY_STATUS_COLORS = Object.freeze({
  green: [22, 163, 74],   // #16A34A — Bridge + Arduino OK
  orange: [245, 158, 11], // #F59E0B — Bridge OK, Arduino disconnected
  red: [220, 38, 38],     // #DC2626 — Bridge error
});

/**
 * Generates a crisp 32x32 System Tray icon PNG with a color-coded status indicator badge.
 * @param {'green' | 'orange' | 'red'} statusColor
 * @returns {Buffer}
 */
function createTrayIconPng(statusColor = 'orange') {
  const size = 32;
  const rgba = Buffer.alloc(size * size * 4);
  const radius = 6;
  const dotRgb = TRAY_STATUS_COLORS[statusColor] || TRAY_STATUS_COLORS.orange;

  // Base dark-blue/slate badge with white 'P'
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isInsideRoundedRect(x, y, size, radius)) {
        continue;
      }
      const nx = x / size;
      const ny = y / size;
      if (isInsideLetterP(nx, ny)) {
        setPixel(rgba, size, x, y, 255, 255, 255, 255);
      } else {
        setPixel(rgba, size, x, y, 30, 64, 175, 255); // #1E40AF
      }
    }
  }

  // Status indicator circle in bottom-right corner with dark halo for contrast
  const dotCx = 23.5;
  const dotCy = 23.5;
  const outerR = 7.5;
  const innerR = 5.6;

  for (let y = 14; y < size; y += 1) {
    for (let x = 14; x < size; x += 1) {
      const dx = x - dotCx;
      const dy = y - dotCy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= innerR) {
        setPixel(rgba, size, x, y, dotRgb[0], dotRgb[1], dotRgb[2], 255);
      } else if (dist <= outerR) {
        setPixel(rgba, size, x, y, 15, 23, 42, 255); // Slate-900 border
      }
    }
  }

  return encodePng(size, size, rgba);
}

module.exports = {
  encodePng,
  wrapPngAsIco,
  createAppIconPng,
  createTrayIconPng,
};
