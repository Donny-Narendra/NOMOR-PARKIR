'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');

const BOX_WIDTH = 44;
const BORDER_EQ = '='.repeat(BOX_WIDTH);
const BORDER_DASH = '-'.repeat(BOX_WIDTH);

const ESC_THREE_BYTE_CMDS = new Set([
  0x21, // ESC ! n  (select print mode)
  0x2d, // ESC - n  (underline)
  0x33, // ESC 3 n  (line spacing)
  0x45, // ESC E n  (emphasized/bold)
  0x4a, // ESC J n  (print and feed n dots)
  0x4d, // ESC M n  (select character font)
  0x61, // ESC a n  (justification)
  0x64, // ESC d n  (print and feed n lines)
  0x74, // ESC t n  (select character code table)
]);

const GS_THREE_BYTE_CMDS = new Set([
  0x21, // GS ! n   (select character size)
  0x42, // GS B n   (reverse print)
  0x48, // GS H n   (select HRI print position)
  0x68, // GS h n   (set barcode height)
  0x77, // GS w n   (set barcode width)
]);

/**
 * Parses a raw ESC/POS buffer byte-by-byte, skipping control sequences so binary parameters
 * never corrupt extracted ASCII text, QR/barcode payloads, or Auto-Cutter detection.
 *
 * @param {Buffer} buffer
 * @returns {{
 *   textLines: string[],
 *   rawText: string,
 *   qrCodes: string[],
 *   primaryQrCode: string | null,
 *   barcodes: string[],
 *   primaryBarcode: string | null,
 *   hasAutoCutter: boolean,
 *   byteLength: number,
 * }}
 */
function parseEscPosBuffer(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.alloc(0);
  const qrCodes = [];
  const barcodes = [];
  let hasAutoCutter = false;
  const textChars = [];

  let i = 0;
  while (i < buf.length) {
    const byte = buf[i];

    // GS ( k pL pH cn fn ... (2D Barcode / QR Code)
    if (byte === 0x1d && buf[i + 1] === 0x28 && buf[i + 2] === 0x6b) {
      if (i + 5 <= buf.length) {
        const pL = buf[i + 3];
        const pH = buf[i + 4];
        const paramLen = pL + (pH << 8);
        const packetEnd = Math.min(buf.length, i + 5 + paramLen);

        // Store QR Code symbol data: cn=0x31 ('1'), fn=0x50 ('P'), m=0x30 ('0')
        if (
          paramLen >= 3 &&
          i + 8 <= packetEnd &&
          buf[i + 5] === 0x31 &&
          buf[i + 6] === 0x50 &&
          buf[i + 7] === 0x30
        ) {
          const qrData = buf.subarray(i + 8, packetEnd).toString('ascii');
          qrCodes.push(qrData);
        }

        i += Math.max(5, 5 + paramLen);
        continue;
      }
      break;
    }

    // GS k 73 n ... (1D Barcode Code 128)
    if (byte === 0x1d && buf[i + 1] === 0x6b && buf[i + 2] === 0x49) {
      if (i + 4 <= buf.length) {
        const len = buf[i + 3];
        const dataStart = i + 4;
        const dataEnd = Math.min(buf.length, dataStart + len);
        let barcodeSlice = buf.subarray(dataStart, dataEnd);
        if (
          barcodeSlice.length >= 2 &&
          barcodeSlice[0] === 0x7b &&
          (barcodeSlice[1] === 0x41 || barcodeSlice[1] === 0x42 || barcodeSlice[1] === 0x43)
        ) {
          barcodeSlice = barcodeSlice.subarray(2);
        }
        barcodes.push(barcodeSlice.toString('ascii'));
        i += 4 + len;
        continue;
      }
      break;
    }

    // GS V ... (Auto-Cutter)
    if (byte === 0x1d && buf[i + 1] === 0x56) {
      hasAutoCutter = true;
      const mode = buf[i + 2];
      if (mode === 0x41 || mode === 0x42) {
        i += 4;
      } else {
        i += 3;
      }
      continue;
    }

    // ESC @ (Initialize printer — 2 bytes)
    if (byte === 0x1b && buf[i + 1] === 0x40) {
      i += 2;
      continue;
    }

    // Common 3-byte ESC commands (ESC a n, ESC E n, ESC d n, ESC ! n, ESC M n, etc.)
    if (byte === 0x1b && ESC_THREE_BYTE_CMDS.has(buf[i + 1])) {
      i += 3;
      continue;
    }

    // Common 3-byte GS commands (GS ! n, GS B n)
    if (byte === 0x1d && GS_THREE_BYTE_CMDS.has(buf[i + 1])) {
      i += 3;
      continue;
    }

    // Ignore CR and collect printable ASCII + LF
    if (byte === 0x0d) {
      i += 1;
      continue;
    }
    if (byte === 0x0a) {
      textChars.push('\n');
      i += 1;
      continue;
    }
    if (byte >= 0x20 && byte <= 0x7e) {
      textChars.push(String.fromCharCode(byte));
    }

    i += 1;
  }

  const rawText = textChars.join('');
  const splitLines = rawText.split('\n').map((line) => line.replace(/\s+$/g, ''));

  // Drop trailing blank lines (typically from ESC d 4 feed before cut)
  while (splitLines.length > 0 && splitLines[splitLines.length - 1] === '') {
    splitLines.pop();
  }

  return {
    textLines: splitLines,
    rawText,
    qrCodes,
    primaryQrCode: qrCodes[0] || null,
    barcodes,
    primaryBarcode: barcodes[0] || null,
    hasAutoCutter,
    byteLength: buf.length,
  };
}

/**
 * Formats a parsed print job into a clean ASCII receipt preview for terminal output.
 * @param {number} jobNumber
 * @param {string} timestamp
 * @param {ReturnType<typeof parseEscPosBuffer>} parsed
 * @returns {string}
 */
function formatReceiptPreview(jobNumber, timestamp, parsed) {
  const safeParsed = parsed || parseEscPosBuffer(Buffer.alloc(0));
  const qrLabel = safeParsed.primaryQrCode || 'TIDAK TERDETEKSI';
  const cutterLabel = safeParsed.hasAutoCutter ? 'TERDETEKSI (GS V)' : 'TIDAK TERDETEKSI';

  const lines = [
    '',
    `+${BORDER_EQ}+`,
    `| JOB #${jobNumber} | ${timestamp} | ${safeParsed.byteLength} bytes`,
    `+${BORDER_DASH}+`,
  ];

  if (safeParsed.textLines.length === 0) {
    lines.push('| (Tidak ada teks ASCII terbaca)');
  } else {
    for (const line of safeParsed.textLines) {
      lines.push(`| ${line}`);
    }
  }

  lines.push(`+${BORDER_DASH}+`);
  lines.push(`| [QR CODE 6 DIGIT]: ${qrLabel}`);
  if (safeParsed.primaryBarcode) {
    lines.push(`| [BARCODE CODE128]: ${safeParsed.primaryBarcode}`);
  }
  lines.push(`| [AUTO-CUTTER]: ${cutterLabel}`);
  lines.push(`+${BORDER_EQ}+`);

  return lines.join('\n');
}

/**
 * Creates a TCP 9100 Thermal Printer Simulator server.
 * @param {{ host?: string, port?: number, silent?: boolean, onJob?: (job: object) => void }} [options={}]
 */
function createSimulatorServer(options = {}) {
  const host =
    typeof options.host === 'string' && options.host.trim() ? options.host.trim() : '127.0.0.1';
  const port = options.port !== undefined && options.port !== null ? Number(options.port) : 9100;
  const silent = Boolean(options.silent);
  const onJob = typeof options.onJob === 'function' ? options.onJob : null;

  const jobs = [];
  const activeSockets = new Set();
  let jobCounter = 0;
  let running = false;

  const server = net.createServer((socket) => {
    activeSockets.add(socket);
    const chunks = [];
    let totalBytes = 0;
    let finalized = false;

    const finalizeJob = () => {
      if (finalized) return;
      finalized = true;
      if (totalBytes === 0) return;

      const fullBuffer = Buffer.concat(chunks, totalBytes);
      jobCounter += 1;
      const timestamp = new Date().toISOString();
      const parsed = parseEscPosBuffer(fullBuffer);
      const job = {
        jobNumber: jobCounter,
        timestamp,
        remoteAddress: socket.remoteAddress || '',
        remotePort: socket.remotePort || 0,
        byteLength: fullBuffer.length,
        parsed,
      };

      jobs.push(job);

      if (!silent) {
        console.log(formatReceiptPreview(job.jobNumber, job.timestamp, job.parsed));
      }

      if (onJob) {
        try {
          onJob(job);
        } catch (callbackErr) {
          if (!silent) {
            console.error('[Simulator] Error di callback onJob:', callbackErr.message);
          }
        }
      }
    };

    socket.on('data', (chunk) => {
      chunks.push(chunk);
      totalBytes += chunk.length;
    });

    socket.on('end', () => {
      finalizeJob();
    });

    socket.on('close', () => {
      finalizeJob();
      activeSockets.delete(socket);
    });

    socket.on('error', (err) => {
      if (!silent) {
        console.error('[Simulator] Socket error:', err.message);
      }
    });
  });

  function start() {
    if (running) {
      return Promise.resolve(server.address());
    }

    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        running = true;
        const addr = server.address();
        if (!silent) {
          console.log(
            `[Simulator] Printer Thermal LAN TCP aktif di ${addr.address}:${addr.port}`
          );
          console.log('[Simulator] Tekan Ctrl+C untuk menghentikan simulator.');
        }
        resolve(addr);
      };

      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
  }

  function stop() {
    if (!running && !server.listening) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      for (const socket of activeSockets) {
        socket.destroy();
      }
      activeSockets.clear();

      server.close(() => {
        running = false;
        resolve();
      });
    });
  }

  return {
    server,
    jobs,
    start,
    stop,
  };
}

/**
 * Loads simulator host & port from hardware-bridge/config.json with safe defaults.
 * @returns {{ host: string, port: number }}
 */
function loadSimulatorConfig() {
  const configPath = path.join(__dirname, '..', 'config.json');
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    const host =
      typeof parsed.simulatorHost === 'string' && parsed.simulatorHost.trim()
        ? parsed.simulatorHost.trim()
        : '127.0.0.1';
    const port = Number.isInteger(Number(parsed.simulatorPort)) && Number(parsed.simulatorPort) > 0
      ? Number(parsed.simulatorPort)
      : 9100;
    return { host, port };
  } catch {
    return { host: '127.0.0.1', port: 9100 };
  }
}

if (require.main === module) {
  const { host, port } = loadSimulatorConfig();
  const sim = createSimulatorServer({ host, port, silent: false });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[Simulator] Menerima ${signal}, menutup server...`);
    await sim.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  sim.start().catch((err) => {
    console.error(`[Simulator] Gagal menjalankan server di ${host}:${port}:`, err.message);
    process.exit(1);
  });
}

module.exports = {
  parseEscPosBuffer,
  formatReceiptPreview,
  createSimulatorServer,
};
