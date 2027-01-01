'use strict';

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const HOP_BY_HOP_OR_ENCODING_HEADERS = new Set([
  'content-encoding',
  'transfer-encoding',
  'content-length',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'upgrade',
]);

/**
 * Sanitizes response headers before caching/serving decompressed buffers.
 * Stripping content-encoding prevents ERR_CONTENT_DECODING_FAILED in Chromium.
 * @param {Headers | Record<string, string>} headersLike
 * @returns {Record<string, string>}
 */
function sanitizeHeadersForCache(headersLike) {
  const out = {};
  if (!headersLike) {
    return out;
  }
  if (typeof headersLike.forEach === 'function') {
    headersLike.forEach((value, key) => {
      const lower = String(key).toLowerCase();
      if (!HOP_BY_HOP_OR_ENCODING_HEADERS.has(lower)) {
        out[lower] = String(value);
      }
    });
    return out;
  }
  for (const [key, value] of Object.entries(headersLike)) {
    const lower = String(key).toLowerCase();
    if (!HOP_BY_HOP_OR_ENCODING_HEADERS.has(lower) && value !== undefined) {
      out[lower] = String(value);
    }
  }
  return out;
}

function hashCacheKey(cacheKey) {
  return crypto.createHash('sha256').update(cacheKey).digest('hex');
}

function isApiPath(pathname) {
  return pathname === '/api' || pathname.startsWith('/api/');
}

function isNavigationRequest(request, pathname) {
  if (request.mode === 'navigate' || request.destination === 'document') {
    return true;
  }
  const accept =
    request.headers && typeof request.headers.get === 'function'
      ? request.headers.get('accept') || ''
      : '';
  if (accept.includes('text/html')) {
    return true;
  }
  return pathname === '/' || !path.extname(pathname);
}

/**
 * First-boot offline status HTML served under the EXACT same target origin
 * (never switches to file:// or http://localhost so IndexedDB stays bound to the same origin).
 * @param {string} targetOrigin
 * @returns {string}
 */
function buildFirstBootOfflineHtml(targetOrigin) {
  const safeOrigin = String(targetOrigin || 'https://nomor-parkir.pages.dev')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>NOMOR-PARKIR Desktop — Menunggu Koneksi Pertama</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #0f172a;
      color: #f8fafc;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 480px;
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 14px;
      padding: 28px;
      box-shadow: 0 20px 50px rgba(0,0,0,0.45);
    }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(245, 158, 11, 0.16);
      border: 1px solid rgba(245, 158, 11, 0.45);
      color: #fcd34d;
      font-size: 12px;
      font-weight: 700;
      margin-bottom: 14px;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 20px;
      line-height: 1.3;
    }
    p {
      margin: 0 0 14px;
      color: #cbd5e1;
      font-size: 14px;
      line-height: 1.6;
    }
    code {
      display: inline-block;
      background: #0f172a;
      border: 1px solid #334155;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 12px;
      color: #93c5fd;
    }
    button {
      margin-top: 8px;
      width: 100%;
      min-height: 46px;
      border: none;
      border-radius: 10px;
      background: #2563eb;
      color: #ffffff;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
    }
    button:hover { background: #1d4ed8; }
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">OFFLINE • CACHE AWAL BELUM TERSEDIA</span>
    <h1>Menunggu Koneksi Pertama ke NOMOR-PARKIR</h1>
    <p>
      Aplikasi belum memiliki salinan cache lokal untuk <code>${safeOrigin}</code>.
      Hubungkan PC pos ke internet satu kali saja agar aset aplikasi tersimpan otomatis di disk
      dan siap berjalan <em>cold-boot</em> tanpa internet di kemudian hari.
    </p>
    <p>
      Local Hardware Bridge (<code>127.0.0.1:3001</code>) tetap aktif di latar belakang.
    </p>
    <button type="button" id="retryBtn" onclick="window.location.reload()">Coba Lagi</button>
  </main>
</body>
</html>`;
}

async function writeCacheEntryAtomic(cacheDir, cacheKey, bodyBuffer, meta) {
  await fsp.mkdir(cacheDir, { recursive: true });
  const hash = hashCacheKey(cacheKey);
  const bodyPath = path.join(cacheDir, `${hash}.body`);
  const metaPath = path.join(cacheDir, `${hash}.meta.json`);
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  const tmpBody = `${bodyPath}.tmp-${suffix}`;
  const tmpMeta = `${metaPath}.tmp-${suffix}`;

  try {
    await fsp.writeFile(tmpBody, bodyBuffer);
    await fsp.rename(tmpBody, bodyPath);
    await fsp.writeFile(tmpMeta, JSON.stringify(meta), 'utf8');
    await fsp.rename(tmpMeta, metaPath);
  } catch (err) {
    await fsp.unlink(tmpBody).catch(() => {});
    await fsp.unlink(tmpMeta).catch(() => {});
    throw err;
  }
}

async function readCacheEntry(cacheDir, cacheKey) {
  const hash = hashCacheKey(cacheKey);
  const bodyPath = path.join(cacheDir, `${hash}.body`);
  const metaPath = path.join(cacheDir, `${hash}.meta.json`);
  try {
    const [body, metaRaw] = await Promise.all([
      fsp.readFile(bodyPath),
      fsp.readFile(metaPath, 'utf8'),
    ]);
    const meta = JSON.parse(metaRaw);
    if (!meta || typeof meta !== 'object') {
      return null;
    }
    return { body, meta };
  } catch {
    return null;
  }
}

/**
 * Clears all files inside the single-origin disk cache directory.
 * @param {string} cacheDir
 */
async function clearOriginCache(cacheDir) {
  if (!cacheDir || !fs.existsSync(cacheDir)) {
    return;
  }
  await fsp.rm(cacheDir, { recursive: true, force: true });
  await fsp.mkdir(cacheDir, { recursive: true });
}

/**
 * Creates a Single-Origin Offline Cache request handler compatible with Electron's
 * `session.defaultSession.protocol.handle('https', handler)` and standalone unit tests.
 *
 * Strategy:
 * - Non-target origins -> transparent passthrough
 * - Non-GET methods or /api/* -> transparent passthrough (NEVER cached)
 * - Target origin GET static/HTML -> Network-First (short timeout 3-5s) + persistent disk fallback
 * - Empty cache on cold-boot navigation -> informative offline page under the SAME target origin
 *
 * @param {{
 *   cacheDir: string,
 *   getTargetOrigin: () => string,
 *   fetchFn: (input: Request, init?: object) => Promise<Response>,
 *   timeoutMs?: number,
 * }} options
 */
function createOriginCacheHandler({ cacheDir, getTargetOrigin, fetchFn, timeoutMs = 4000 }) {
  return async function handleHttpsRequest(request) {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return fetchFn(request, { bypassCustomProtocolHandlers: true });
    }

    const targetOrigin = String(getTargetOrigin() || '').toLowerCase();
    const reqOrigin = url.origin.toLowerCase();
    const method = String(request.method || 'GET').toUpperCase();

    // 1. Transparent passthrough for other domains, non-GET methods, and /api/*
    if (reqOrigin !== targetOrigin || method !== 'GET' || isApiPath(url.pathname)) {
      return fetchFn(request, { bypassCustomProtocolHandlers: true });
    }

    const cacheKey = `${url.pathname}${url.search}`;
    const isNav = isNavigationRequest(request, url.pathname);

    // 2. Network-First with short timeout
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    try {
      const networkResponse = await fetchFn(request, {
        bypassCustomProtocolHandlers: true,
        signal: controller.signal,
      });
      clearTimeout(timer);

      // Cache successful 2xx responses to disk
      if (networkResponse && networkResponse.status >= 200 && networkResponse.status < 300) {
        const arrayBuf = await networkResponse.arrayBuffer();
        const bodyBuffer = Buffer.from(arrayBuf);
        const sanitizedHeaders = sanitizeHeadersForCache(networkResponse.headers);

        const meta = {
          url: url.toString(),
          pathname: url.pathname,
          status: networkResponse.status,
          statusText: networkResponse.statusText || 'OK',
          headers: sanitizedHeaders,
          cachedAt: new Date().toISOString(),
        };

        // Persist exact route AND also update '/' fallback when serving HTML document
        await writeCacheEntryAtomic(cacheDir, cacheKey, bodyBuffer, meta).catch(() => {});
        if (isNav && cacheKey !== '/' && (sanitizedHeaders['content-type'] || '').includes('text/html')) {
          await writeCacheEntryAtomic(cacheDir, '/', bodyBuffer, meta).catch(() => {});
        }

        return new Response(bodyBuffer, {
          status: networkResponse.status,
          statusText: networkResponse.statusText,
          headers: sanitizedHeaders,
        });
      }

      // If server returned 5xx, try disk cache fallback before surfacing error
      if (networkResponse && networkResponse.status >= 500) {
        throw new Error(`Upstream HTTP ${networkResponse.status}`);
      }

      return networkResponse;
    } catch {
      clearTimeout(timer);

      // 3. Offline / Timeout Fallback from persistent disk cache
      let cached = await readCacheEntry(cacheDir, cacheKey);
      if (!cached && isNav && cacheKey !== '/') {
        cached = await readCacheEntry(cacheDir, '/');
      }

      if (cached) {
        const headers = {
          ...(cached.meta.headers || {}),
          'x-np-cache': 'hit',
        };
        return new Response(cached.body, {
          status: cached.meta.status || 200,
          statusText: cached.meta.statusText || 'OK',
          headers,
        });
      }

      // 4. First-boot offline with completely empty cache (still under SAME target origin!)
      if (isNav) {
        return new Response(buildFirstBootOfflineHtml(targetOrigin), {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'x-np-cache': 'empty-cold-boot',
          },
        });
      }

      return new Response('Offline: aset belum tersimpan di cache lokal.', {
        status: 503,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        },
      });
    }
  };
}

module.exports = {
  createOriginCacheHandler,
  clearOriginCache,
  sanitizeHeadersForCache,
  buildFirstBootOfflineHtml,
  isApiPath,
};
