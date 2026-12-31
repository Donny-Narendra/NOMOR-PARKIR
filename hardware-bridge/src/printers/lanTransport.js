'use strict';

const net = require('net');

/**
 * Formats a low-level socket error into a clear Indonesian message while preserving error code.
 * @param {NodeJS.ErrnoException} err
 * @param {string} host
 * @param {number} port
 * @returns {Error}
 */
function formatTcpError(err, host, port) {
  const code = err && err.code ? String(err.code) : 'UNKNOWN';
  let message;

  switch (code) {
    case 'ECONNREFUSED':
      message = `Koneksi ke printer TCP ditolak (${host}:${port}) [ECONNREFUSED]. Pastikan printer/simulator aktif.`;
      break;
    case 'EHOSTUNREACH':
      message = `Printer TCP tidak dapat dijangkau (${host}:${port}) [EHOSTUNREACH]. Periksa kabel atau jaringan LAN.`;
      break;
    case 'ETIMEDOUT':
      message = `Koneksi ke printer TCP timeout (${host}:${port}) [ETIMEDOUT]. Periksa status printer dan jaringan.`;
      break;
    case 'ENOTFOUND':
      message = `Alamat host printer TCP tidak ditemukan (${host}:${port}) [ENOTFOUND].`;
      break;
    default:
      message = `Gagal mengirim data ke printer TCP (${host}:${port}) [${code}]: ${
        err && err.message ? err.message : 'kesalahan tidak dikenal'
      }`;
      break;
  }

  const wrapped = new Error(message);
  wrapped.code = code;
  return wrapped;
}

/**
 * Sends a raw ESC/POS Buffer over a TCP socket (default port 9100 for LAN thermal printers & simulator).
 * Always destroys the socket on completion, timeout, or error.
 *
 * @param {{ host: string, port: number, buffer: Buffer, timeoutMs?: number }} options
 * @returns {Promise<{ ok: true, bytesSent: number, host: string, port: number }>}
 */
function sendRawToTcp({ host, port, buffer, timeoutMs = 3000 } = {}) {
  const trimmedHost = typeof host === 'string' ? host.trim() : '';
  const parsedPort = Number(port);
  const parsedTimeout = Number(timeoutMs);
  const effectiveTimeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? Math.round(parsedTimeout) : 3000;

  if (!trimmedHost) {
    return Promise.reject(
      new Error('Host printer TCP tidak boleh kosong (lanPrinterHost/simulatorHost).')
    );
  }

  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    return Promise.reject(
      new Error(`Port printer TCP tidak valid: ${port}. Harus bilangan bulat 1-65535.`)
    );
  }

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return Promise.reject(new Error('Buffer ESC/POS tidak valid atau kosong.'));
  }

  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;
    let writeDone = false;
    let finishGraceTimer = null;

    const cleanup = () => {
      if (finishGraceTimer) {
        clearTimeout(finishGraceTimer);
        finishGraceTimer = null;
      }
      socket.removeAllListeners();
      if (!socket.destroyed) {
        socket.destroy();
      }
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        ok: true,
        bytesSent: buffer.length,
        host: trimmedHost,
        port: parsedPort,
      });
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    socket.setTimeout(effectiveTimeoutMs);

    socket.on('timeout', () => {
      const err = new Error(
        `Printer TCP timeout setelah ${effectiveTimeoutMs}ms (${trimmedHost}:${parsedPort})`
      );
      err.code = 'ETIMEDOUT';
      fail(err);
    });

    socket.on('error', (err) => {
      fail(formatTcpError(err, trimmedHost, parsedPort));
    });

    socket.on('connect', () => {
      socket.write(buffer, (writeErr) => {
        if (writeErr) {
          fail(formatTcpError(writeErr, trimmedHost, parsedPort));
          return;
        }
        writeDone = true;
        socket.end();
      });
    });

    socket.on('finish', () => {
      if (!writeDone || settled) return;
      // Give the peer a brief window to ACK FIN cleanly before tearing down sockets
      // (some real LAN thermal printers keep port 9100 half-open after receiving a job).
      const graceMs = Math.min(250, effectiveTimeoutMs);
      finishGraceTimer = setTimeout(() => {
        succeed();
      }, graceMs);
    });

    socket.on('close', (hadError) => {
      if (settled) return;
      if (!hadError && writeDone) {
        succeed();
      } else if (!hadError) {
        const err = new Error(
          `Koneksi ke printer TCP ditutup sebelum data selesai dikirim (${trimmedHost}:${parsedPort}).`
        );
        err.code = 'ECONNRESET';
        fail(err);
      }
    });

    socket.connect(parsedPort, trimmedHost);
  });
}

module.exports = {
  sendRawToTcp,
};
