'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  DEFAULT_PIN,
  loadDesktopConfig,
  verifyPin,
  changeSupervisorPin,
} = require('../src/configStore');
const {
  createOriginCacheHandler,
  clearOriginCache,
} = require('../src/originCache');
const { createAppIconPng, wrapPngAsIco, createTrayIconPng } = require('../src/iconGenerator');
const { ArduinoManager } = require('../../hardware-bridge/src/arduino');

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('1. Supervisor PIN: default PIN 123456 ter-hash SHA-256 + salt, verifikasi, dan ubah PIN', (t) => {
  const dir = makeTempDir(t, 'np-desktop-pin-');
  const cfgPath = path.join(dir, 'config.json');

  const initial = loadDesktopConfig(cfgPath);
  assert.equal(DEFAULT_PIN, '123456');
  assert.ok(initial.pinHash && initial.pinHash.length === 64, 'pinHash harus SHA-256 64 hex char');
  assert.ok(initial.pinSalt && initial.pinSalt.length === 32, 'pinSalt harus 32 hex char');

  const rawFile = fs.readFileSync(cfgPath, 'utf8');
  assert.equal(rawFile.includes('123456'), false, 'PIN tidak boleh tersimpan dalam plaintext!');

  assert.equal(verifyPin('123456', initial), true);
  assert.equal(verifyPin('000000', initial), false);
  assert.equal(verifyPin('', initial), false);

  // Ubah PIN dengan PIN lama salah -> gagal
  assert.throws(() => changeSupervisorPin(cfgPath, '999999', '654321'), /PIN lama tidak sesuai/);

  // Ubah PIN dengan format PIN baru tidak valid -> gagal
  assert.throws(() => changeSupervisorPin(cfgPath, '123456', '12'), /4 hingga 12 digit/);
  assert.throws(() => changeSupervisorPin(cfgPath, '123456', 'abcd'), /4 hingga 12 digit/);

  // Ubah PIN valid -> berhasil, PIN lama ditolak, PIN baru diterima
  const changed = changeSupervisorPin(cfgPath, '123456', '654321');
  assert.equal(changed.ok, true);

  const reloaded = loadDesktopConfig(cfgPath);
  assert.notEqual(reloaded.pinSalt, initial.pinSalt, 'Salt harus baru setiap ganti PIN');
  assert.equal(verifyPin('123456', reloaded), false);
  assert.equal(verifyPin('654321', reloaded), true);
});

test('2. Single-Origin Offline Cache: Network-First online, cold-boot offline fallback, bypass /api/* & non-GET, dan halaman cold-boot kosong', async (t) => {
  const cacheDir = makeTempDir(t, 'np-desktop-cache-');
  const TARGET_ORIGIN = 'https://nomor-parkir.pages.dev';

  let online = false;
  let fetchCalls = [];

  const mockFetch = async (request, init) => {
    fetchCalls.push({
      url: request.url,
      method: request.method,
      bypass: Boolean(init && init.bypassCustomProtocolHandlers),
    });

    if (!online) {
      throw new Error('ERR_INTERNET_DISCONNECTED');
    }

    const u = new URL(request.url);
    if (u.pathname === '/') {
      return new Response('<html><body><h1>NOMOR-PARKIR APP</h1></body></html>', {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-encoding': 'br',
          'cache-control': 'public, max-age=60',
        },
      });
    }
    if (u.pathname === '/assets/app.js') {
      return new Response('console.log("app v1");', {
        status: 200,
        headers: {
          'content-type': 'application/javascript; charset=utf-8',
          'content-encoding': 'gzip',
        },
      });
    }
    if (u.pathname === '/api/parking/active') {
      return new Response(JSON.stringify({ transactions: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('OK OTHER', { status: 200 });
  };

  const handler = createOriginCacheHandler({
    cacheDir,
    getTargetOrigin: () => TARGET_ORIGIN,
    fetchFn: mockFetch,
    timeoutMs: 1500,
  });

  // 2a. Cold-boot pertama kali saat offline & cache masih kosong -> halaman informatif dengan tombol Coba Lagi
  const emptyColdBootRes = await handler(
    new Request(`${TARGET_ORIGIN}/`, { method: 'GET', headers: { accept: 'text/html' } })
  );
  assert.equal(emptyColdBootRes.status, 200);
  assert.equal(emptyColdBootRes.headers.get('x-np-cache'), 'empty-cold-boot');
  const emptyHtml = await emptyColdBootRes.text();
  assert.ok(emptyHtml.includes('Coba Lagi'), 'Halaman offline awal harus memiliki tombol Coba Lagi');
  assert.ok(emptyHtml.includes(TARGET_ORIGIN));

  // 2b. Saat online -> Network-First mengambil versi terbaru, menyimpannya ke disk, & menghapus content-encoding
  online = true;
  const onlineHtmlRes = await handler(
    new Request(`${TARGET_ORIGIN}/`, { method: 'GET', headers: { accept: 'text/html' } })
  );
  assert.equal(onlineHtmlRes.status, 200);
  assert.equal(onlineHtmlRes.headers.get('content-encoding'), null, 'content-encoding harus dibersihkan');
  assert.ok((await onlineHtmlRes.text()).includes('NOMOR-PARKIR APP'));

  const onlineJsRes = await handler(new Request(`${TARGET_ORIGIN}/assets/app.js`, { method: 'GET' }));
  assert.equal(onlineJsRes.status, 200);
  assert.equal(onlineJsRes.headers.get('content-encoding'), null);
  assert.equal(await onlineJsRes.text(), 'console.log("app v1");');

  // 2c. Request /api/* dan non-GET saat online -> dipassthrough dan TIDAK masuk cache
  const apiRes = await handler(new Request(`${TARGET_ORIGIN}/api/parking/active`, { method: 'GET' }));
  assert.equal(apiRes.status, 200);
  assert.equal(fetchCalls[fetchCalls.length - 1].bypass, true);

  // 2d. Mode OFFLINE (cold-boot tanpa internet): HTML, SPA route /dispenser, dan aset JS disajikan dari disk cache
  online = false;
  const offlineRootRes = await handler(
    new Request(`${TARGET_ORIGIN}/`, { method: 'GET', headers: { accept: 'text/html' } })
  );
  assert.equal(offlineRootRes.status, 200);
  assert.equal(offlineRootRes.headers.get('x-np-cache'), 'hit');
  assert.ok((await offlineRootRes.text()).includes('NOMOR-PARKIR APP'));

  const offlineSpaRes = await handler(
    new Request(`${TARGET_ORIGIN}/dispenser`, { method: 'GET', headers: { accept: 'text/html' } })
  );
  assert.equal(offlineSpaRes.status, 200);
  assert.equal(offlineSpaRes.headers.get('x-np-cache'), 'hit');
  assert.ok((await offlineSpaRes.text()).includes('NOMOR-PARKIR APP'));

  const offlineJsRes = await handler(new Request(`${TARGET_ORIGIN}/assets/app.js`, { method: 'GET' }));
  assert.equal(offlineJsRes.status, 200);
  assert.equal(offlineJsRes.headers.get('x-np-cache'), 'hit');
  assert.equal(await offlineJsRes.text(), 'console.log("app v1");');

  // 2e. Request /api/* dan POST saat offline WAJIB gagal alami (bypass cache agar IndexedDB/sync_queue bekerja)
  await assert.rejects(
    () => handler(new Request(`${TARGET_ORIGIN}/api/parking/active`, { method: 'GET' })),
    /ERR_INTERNET_DISCONNECTED/
  );
  await assert.rejects(
    () => handler(new Request(`${TARGET_ORIGIN}/api/parking/entry`, { method: 'POST', body: '{}' })),
    /ERR_INTERNET_DISCONNECTED/
  );

  // 2f. Domain eksternal dipassthrough tanpa cache
  await assert.rejects(
    () => handler(new Request('https://other.example.com/lib.js', { method: 'GET' })),
    /ERR_INTERNET_DISCONNECTED/
  );

  // 2g. clearOriginCache mengosongkan cache
  await clearOriginCache(cacheDir);
  const afterClear = await handler(
    new Request(`${TARGET_ORIGIN}/`, { method: 'GET', headers: { accept: 'text/html' } })
  );
  assert.equal(afterClear.headers.get('x-np-cache'), 'empty-cold-boot');
});

test('3. Siklus Restart Koneksi Arduino: force close -> jeda -> reconnect tanpa duplikasi listener ENTRY_PRESSED', async () => {
  const createdPorts = [];

  class MockParser extends EventEmitter {}
  class MockSerialPort extends EventEmitter {
    constructor(opts) {
      super();
      this.path = opts.path;
      this.baudRate = opts.baudRate;
      this.isOpen = false;
      this.closeCalls = 0;
      this.parser = null;
      createdPorts.push(this);
    }
    pipe(parser) {
      this.parser = parser;
      return parser;
    }
    open(cb) {
      this.isOpen = true;
      this.emit('open');
      if (cb) cb(null);
    }
    close(cb) {
      this.isOpen = false;
      this.closeCalls += 1;
      this.emit('close');
      if (cb) cb(null);
    }
    static async list() {
      return [{ path: 'COM4', vendorId: '1a86' }];
    }
  }

  const statuses = [];
  let entryCount = 0;
  const arduino = new ArduinoManager({
    config: { arduinoPort: 'COM4', arduinoBaudRate: 115200, autoDetectArduino: true },
    getActiveClientCount: () => 1,
    SerialPortClass: MockSerialPort,
    ReadlineParserClass: MockParser,
    logger: { info() {}, warn() {}, log() {} },
  });

  arduino.on('status', (st) => statuses.push(st));
  arduino.on('entry_pressed', () => {
    entryCount += 1;
  });

  await arduino.start();
  assert.equal(createdPorts.length, 1);
  assert.equal(arduino.getStatus().connected, true);

  // Trigger sebelum restart
  createdPorts[0].parser.emit('data', 'ENTRY_PRESSED\r');
  assert.equal(entryCount, 1);

  // Restart dengan jeda terukur (50ms pada test; default produksi 1500ms diverifikasi terpisah)
  const startedAt = Date.now();
  const finalStatus = await arduino.restart({ delayMs: 60 });
  const elapsedMs = Date.now() - startedAt;

  assert.ok(elapsedMs >= 45, `Restart harus menunggu delay (elapsed=${elapsedMs}ms)`);
  assert.equal(createdPorts[0].closeCalls, 1, 'Port lama wajib ditutup paksa');
  assert.equal(createdPorts.length, 2, 'Port baru wajib dibuka ulang');
  assert.equal(finalStatus.connected, true);
  assert.ok(
    statuses.some((s) => s.connected === false),
    'Status terputus/menyambung ulang harus dipancarkan selama restart'
  );

  // Pastikan listener pada port lama sudah dicabut dan port baru hanya memicu 1 kali
  createdPorts[0].parser.emit('data', 'ENTRY_PRESSED\r');
  assert.equal(entryCount, 1);

  createdPorts[1].parser.emit('data', 'ENTRY_PRESSED\r');
  assert.equal(entryCount, 2);

  // Pastikan default delay di source adalah 1500 ms
  const arduinoSrc = fs.readFileSync(
    path.join(__dirname, '..', '..', 'hardware-bridge', 'src', 'arduino.js'),
    'utf8'
  );
  assert.ok(arduinoSrc.includes(': 1500'), 'Default restart delay harus 1500 ms');

  await arduino.stop();
});

test('4. Generator ikon PNG & ICO valid secara terprogram tanpa dependensi native', () => {
  const png = createAppIconPng(256);
  const ico = wrapPngAsIco(png);
  const green = createTrayIconPng('green');
  const orange = createTrayIconPng('orange');
  const red = createTrayIconPng('red');

  // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(png.subarray(0, 8).equals(pngMagic));
  assert.ok(green.subarray(0, 8).equals(pngMagic));
  assert.ok(orange.subarray(0, 8).equals(pngMagic));
  assert.ok(red.subarray(0, 8).equals(pngMagic));

  // ICO header: 00 00 01 00 01 00
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 1);
  assert.equal(ico.length, 22 + png.length);
});
