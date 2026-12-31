---
phase: 16
plan: 4
wave: 3
depends_on:
  - 16-2
  - 16-3
files_modified:
  - hardware-bridge/src/bridge.js
  - hardware-bridge/start-bridge.bat
  - hardware-bridge/start-simulator.bat
  - hardware-bridge/README.md
  - hardware-bridge/test/bridge.test.js
autonomous: true
user_setup: []

must_haves:
  truths:
    - "src/bridge.js hanya mendengarkan pada 127.0.0.1:bridgePort (default 3001) dengan header CORS & Access-Control-Allow-Private-Network: true untuk origin https://nomor-parkir.pages.dev, https://*.nomor-parkir.pages.dev, http://localhost:*, dan http://127.0.0.1:*"
    - "POST /api/entry/print-and-open menegakkan prinsip Fail-Safe Cetak-Baru-Buka: jika pengiriman ke printer gagal/timeout/printer mati, kembalikan HTTP 502 dan TIDAK mengirim OPEN_ENTRY ke Arduino"
    - "POST /api/config/printer memvalidasi input, menyimpan perubahan mode/USB/LAN secara permanen ke config.json, dan menyiarkan STATUS terbaru ke seluruh klien WebSocket"
    - "Seluruh endpoint REST (/, /api/status, /api/printers/usb, /api/config/printer, /api/entry/print-and-open, /api/printer/test, /api/gate/open-entry, /open-entry, /api/gate/open-exit, /open-exit) dan WebSocket (STATUS & ENTRY_PRESSED) berjalan pada port yang sama"
    - "start-bridge.bat, start-simulator.bat, dan README.md lengkap untuk operasional Windows harian serta migrasi USB -> LAN + Auto-Start Windows"
    - "Suite uji otomatis (npm test di dalam hardware-bridge/) lulus 100% dan build root Cloudflare Pages (npm run typecheck dan npm run build) tetap lulus tanpa error"
  artifacts:
    - "hardware-bridge/src/bridge.js mengekspor createBridgeServer, isAllowedOrigin, dan berjalan langsung via npm run bridge"
    - "hardware-bridge/start-bridge.bat dan hardware-bridge/start-simulator.bat siap klik-ganda di Windows"
    - "hardware-bridge/README.md mendokumentasikan instalasi, pemilihan Printer USB, uji Simulator, migrasi Printer LAN, dan Auto-Start Windows"
    - "hardware-bridge/test/bridge.test.js menguji ESC/POS, Simulator TCP 9100, Fail-Safe HTTP 502, sukses cetak+buka, serta endpoint status & USB printers"
  key_links:
    - "hardware-bridge/src/bridge.js mengintegrasikan src/printers/index.js, src/arduino.js, config.json, dan public/index.html"
    - "hardware-bridge/test/bridge.test.js menguji end-to-end escpos.js, lanTransport.js, simulator.js, dan bridge.js"
---

# Plan 16.4: HTTP + WebSocket Bridge Server (`src/bridge.js`), Skrip Windows/README & Verifikasi Uji Otomatis

<objective>
Menyatukan seluruh subsistem ke dalam server HTTP + WebSocket lokal (`hardware-bridge/src/bridge.js`) dengan pengaman CORS/Private Network Access dan prinsip Fail-Safe Cetak-Baru-Buka, melengkapi skrip klik-ganda Windows & panduan `README.md`, serta membangun dan menjalankan suite uji otomatis (`npm test`) beserta verifikasi isolasi root proyek.

Purpose: Menyelesaikan Local Hardware Bridge yang siap uji langsung di PC loket Windows hari ini dengan Printer USB maupun Simulator, dan siap migrasi instan ke Printer LAN tanpa modifikasi kode.
Output: `hardware-bridge/src/bridge.js`, `hardware-bridge/start-bridge.bat`, `hardware-bridge/start-simulator.bat`, `hardware-bridge/README.md`, dan `hardware-bridge/test/bridge.test.js`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- hardware-bridge/config.json
- hardware-bridge/src/escpos.js
- hardware-bridge/src/printers/index.js
- hardware-bridge/src/arduino.js
- hardware-bridge/src/simulator.js
- hardware-bridge/public/index.html
</context>

<tasks>

<task type="auto">
  <name>Implementasikan HTTP + WebSocket Bridge Server dengan CORS/PNA & Fail-Safe (src/bridge.js)</name>
  <files>hardware-bridge/src/bridge.js</files>
  <action>
    Buat `hardware-bridge/src/bridge.js` menggunakan modul bawaan `http`, `fs`, `path` dan `WebSocketServer` dari `ws`:
    1. **CORS & Private Network Access (`isAllowedOrigin(origin)`):**
       - Izinkan origin:
         * `https://nomor-parkir.pages.dev`
         * `https://<subdomain>.nomor-parkir.pages.dev` (regex `/^https:\/\/[a-z0-9-]+\.nomor-parkir\.pages\.dev$/i`)
         * `http://localhost:<port>` atau `http://localhost` (regex `/^http:\/\/localhost(:\d+)?$/i`)
         * `http://127.0.0.1:<port>` atau `http://127.0.0.1` (regex `/^http:\/\/127\.0\.0\.1(:\d+)?$/i`)
       - Jika `origin` diizinkan, set header:
         * `Access-Control-Allow-Origin: <origin>`
         * `Vary: Origin`
         * `Access-Control-Allow-Methods: GET, POST, OPTIONS`
         * `Access-Control-Allow-Headers: Content-Type, Accept`
         * `Access-Control-Allow-Private-Network: true`
       - Tangani preflight `OPTIONS` dengan HTTP `204` dan header CORS/PNA tersebut.
    2. **Factory `createBridgeServer({ configPath, configOverride, arduinoManager, printTicketFn, listWindowsPrintersFn, autoStartArduino = true } = {})`:**
       - Muat `config.json` dari `configPath` (default `path.join(__dirname, '..', 'config.json')`) dan gabungkan dengan `configOverride` (bila ada).
       - Sediakan helper `saveConfig(nextConfig)` yang menulis JSON terformat rapi ke `configPath` secara aman (tulis ke file temp lalu rename atau `writeFileSync` UTF-8) hanya ketika `configPath` tersedia.
       - Siapkan `WebSocketServer({ server })` pada HTTP server yang sama (`127.0.0.1:${config.bridgePort}`):
         * Helper `getActiveClientCount()` menghitung jumlah klien dengan `ws.readyState === WebSocket.OPEN`.
         * Helper `buildStatusPayload()` mengembalikan:
           `{ ok: true, bridge: { host: '127.0.0.1', port, uptimeSeconds, wsClients }, arduino: arduino.getStatus(), printer: getActivePrinterSummary(config), config: { siteName: config.siteName, lostTicketFine: config.lostTicketFine } }`.
         * Helper `broadcast(messageObj)` mengirim JSON ke semua klien WS terbuka.
         * Saat klien WS baru tersambung -> langsung kirim `{ type: 'STATUS', data: buildStatusPayload(), timestamp }`.
         * Hubungkan event dari `ArduinoManager`:
           - `'status'` -> `broadcast({ type: 'STATUS', data: buildStatusPayload(), timestamp })`
           - `'entry_pressed'` -> `broadcast({ type: 'ENTRY_PRESSED', timestamp: payload.timestamp })`
       - Pasang router REST lengkap (dengan JSON body parser aman batas 1 MB dan error handling 400 untuk JSON rusak):
         * `GET /` -> sajikan `hardware-bridge/public/index.html` (`Content-Type: text/html; charset=utf-8`).
         * `GET /api/status` -> HTTP `200` JSON `buildStatusPayload()`.
         * `GET /api/printers/usb` -> panggil `listWindowsPrintersFn()`, kembalikan HTTP `200` `{ ok: true, printers }`.
         * `POST /api/config/printer` -> terima `{ printerMode, usbPrinterName, lanPrinterHost, lanPrinterPort }`:
           - Validasi `printerMode` harus termasuk `['usb', 'lan', 'simulator']` (jika tidak -> HTTP `400`).
           - Validasi jika `lanPrinterHost` diberikan -> string non-kosong; jika `lanPrinterPort` diberikan -> integer `1..65535` (jika tidak -> HTTP `400`).
           - Update objek `config` in-memory, simpan permanen ke `config.json` via `saveConfig(config)`, panggil `broadcast({ type: 'STATUS', ... })`, dan kembalikan HTTP `200` `{ ok: true, status: buildStatusPayload() }`.
         * `POST /api/entry/print-and-open` (**FAIL-SAFE CETAK-BARU-BUKA**):
           - Langkah 1: Jalankan `await printTicketFn(body, config)` terlebih dahulu.
           - Jika Langkah 1 melempar error (printer mati, timeout, `ECONNREFUSED`, USB printer belum dipilih / spooler gagal): LANGSUNG kembalikan HTTP `502` `{ ok: false, stage: 'printer', gateOpened: false, error: err.message }` dan **JANGAN PERNAH** memanggil `arduino.sendCommand('OPEN_ENTRY')`!
           - Langkah 2 (HANYA jika Langkah 1 sukses): Jalankan `await arduino.sendCommand('OPEN_ENTRY')`.
           - Jika Arduino tidak terhubung/gagal saat Langkah 2: kembalikan HTTP `503` `{ ok: false, stage: 'arduino', printed: true, gateOpened: false, printResult, error: err.message }`.
           - Jika keduanya sukses: kembalikan HTTP `200` `{ ok: true, printed: true, gateOpened: true, printResult, gateResult }`.
         * `POST /api/printer/test` -> kirim karcis uji `{ ticket_number: '119999', site_name: config.siteName, vehicle_name: 'Ditentukan di Keluar', rate_text: 'KARCIS UJI PRINTER (QR 6 DIGIT)', lost_ticket_fine: config.lostTicketFine }` (atau override field dari `body`) via `printTicketFn` TANPA memicu relay Arduino; bila gagal kembalikan HTTP `502`.
         * `POST /api/gate/open-entry` dan alias `POST /open-entry` -> panggil `arduino.sendCommand('OPEN_ENTRY')` (HTTP `200` jika sukses, HTTP `503` jika Arduino terputus).
         * `POST /api/gate/open-exit` dan alias `POST /open-exit` -> panggil `arduino.sendCommand('OPEN_EXIT')` (HTTP `200` jika sukses, HTTP `503` jika Arduino terputus).
         * Route lain -> HTTP `404` JSON `{ ok: false, error: 'Endpoint tidak ditemukan' }`.
       - Listen EKSKLUSIF pada host `'127.0.0.1'` (bukan `0.0.0.0` demi keamanan lokal).
       - Kembalikan `{ server, wss, arduino, start(), stop(), getConfig() }`.
    3. Jika dijalankan langsung (`require.main === module`): jalankan `createBridgeServer().start()`, tampilkan banner log ringkas (`http://127.0.0.1:3001`, mode printer, status Arduino), dan tangani `SIGINT`/`SIGTERM` dengan shutdown bersih.
    AVOID: Membuka server di `0.0.0.0` atau mengirim `OPEN_ENTRY` sebelum `await printTicketFn(...)` selesai sukses because melanggar batasan keamanan lokal dan prinsip fail-safe cetak-baru-buka.
  </action>
  <verify>node -e "const { isAllowedOrigin } = require('./hardware-bridge/src/bridge'); const ok = isAllowedOrigin('https://nomor-parkir.pages.dev') && isAllowedOrigin('https://preview-123.nomor-parkir.pages.dev') && isAllowedOrigin('http://localhost:5173') && isAllowedOrigin('http://127.0.0.1:3001') && !isAllowedOrigin('https://evil.example.com'); if (!ok) process.exit(1); console.log('BRIDGE_CORS_OK');"</verify>
  <done>`hardware-bridge/src/bridge.js` menegakkan CORS + Private Network Access, listen di `127.0.0.1`, melayani seluruh endpoint REST + WebSocket, dan menerapkan fail-safe HTTP `502` pada `/api/entry/print-and-open`.</done>
</task>

<task type="auto">
  <name>Buat skrip Windows (start-bridge.bat, start-simulator.bat) dan panduan lengkap (README.md)</name>
  <files>hardware-bridge/start-bridge.bat, hardware-bridge/start-simulator.bat, hardware-bridge/README.md</files>
  <action>
    1. Buat `hardware-bridge/start-bridge.bat`:
       - `@echo off`, `chcp 65001 >nul`, `title NOMOR-PARKIR Local Hardware Bridge (Port 3001)`, `cd /d "%~dp0"`.
       - Cek keberadaan `node` dan `node_modules` (jika `node_modules` belum ada, otomatis jalankan `npm install` atau beri pesan jelas).
       - Jalankan `npm run bridge`, dan `pause` di akhir bila keluar agar teknisi dapat membaca pesan error bila terjadi masalah.
    2. Buat `hardware-bridge/start-simulator.bat`:
       - `@echo off`, `chcp 65001 >nul`, `title NOMOR-PARKIR Simulator Printer Thermal LAN (TCP 9100)`, `cd /d "%~dp0"`.
       - Jalankan `npm run simulator`, dan `pause` di akhir bila keluar.
    3. Buat `hardware-bridge/README.md` dalam Bahasa Indonesia yang praktis dan langsung pakai untuk teknisi loket Windows:
       - Ringkasan arsitektur & persyaratan (Node.js LTS di Windows, Arduino Nano `COM3` 115200 baud, isolasi penuh dari Cloudflare Pages).
       - **1. Instalasi Awal** (`cd hardware-bridge`, `npm install`, `start-bridge.bat`).
       - **2. Cara Uji & Memilih Printer Thermal USB (Windows)** — tekankan bekerja dengan driver standar Windows tanpa Zadig; buka `http://127.0.0.1:3001`, pilih mode **Printer Thermal USB (Windows)**, klik **Refresh Daftar Printer**, pilih nama printer dari dropdown, klik **Simpan Mode Printer**, lalu klik **Tes Cetak Karcis (QR 6 Digit)**.
       - **3. Cara Uji Menggunakan Simulator Printer LAN (Tanpa Kertas)** — klik ganda `start-simulator.bat`, pilih mode **Simulator LAN (`127.0.0.1:9100`)** di Panel Uji Meja, tes cetak & uji skenario fail-safe (matikan simulator -> portal masuk tidak terbuka).
       - **4. Cara Migrasi ke Printer Thermal LAN (TCP Port 9100)** — cukup ubah mode di Panel Uji Meja (atau `config.json`) ke `lan` dengan IP `192.168.1.200` & Port `9100` tanpa mengubah satu baris kode pun.
       - **5. Pengaturan Auto-Start Windows (Operasional Loket 24/7)** — langkah konkret via `shell:startup` (shortcut ke `start-bridge.bat`) DAN opsi Task Scheduler (*At log on* / *At startup* dengan *Restart on failure*).
       - **6. Daftar Endpoint REST & WebSocket** serta langkah troubleshooting singkat (COM port berubah, USB printer offline, firewall lokal).
    AVOID: Menulis instruksi instalasi driver Zadig/WinUSB karena mode USB menggunakan Windows Raw Spooler (`winspool.drv`) yang justru dirancang agar driver bawaan printer tetap dipakai.
  </action>
  <verify>Test-Path hardware-bridge/start-bridge.bat; Test-Path hardware-bridge/start-simulator.bat; Test-Path hardware-bridge/README.md; Select-String -Path hardware-bridge/README.md -Pattern "Auto-Start|127\.0\.0\.1:3001|192\.168\.1\.200|winspool" -Quiet</verify>
  <done>`start-bridge.bat`, `start-simulator.bat`, dan `README.md` selesai dibuat dan mencakup seluruh panduan operasional USB, Simulator, migrasi LAN, dan Auto-Start Windows.</done>
</task>

<task type="auto">
  <name>Bangun suite uji otomatis (test/bridge.test.js) dan verifikasi isolasi build root</name>
  <files>hardware-bridge/test/bridge.test.js</files>
  <action>
    Buat `hardware-bridge/test/bridge.test.js` menggunakan `node:test` dan `node:assert/strict` (bawaan Node.js, tanpa menambah dependensi dev) yang mencakup seluruh kriteria verifikasi secara deterministik dan memakai file config sementara (agar `hardware-bridge/config.json` asli tidak berubah setelah test selesai):
    1. **Test 1 — ESC/POS Builder (`escpos.js`):**
       - Verifikasi `buildTicketBuffer({ ticket_number: '119999', site_name: 'PARKIR WISATA', lost_ticket_fine: 15000 })` memuat byte:
         * Init `0x1B 0x40`
         * Hero Block `0x1D 0x21 0x22`
         * Native QR Code `0x1D 0x28 0x6B` + store header `0x31 0x50 0x30` diikuti `'119999'`
         * Feed `0x1B 0x64 0x04` & Auto-Cutter `0x1D 0x56 0x42 0x00`
         * Teks `PARKIR WISATA`, `KARCIS PARKIR MASUK`, `Ditentukan di Keluar`, `SIMPAN KARCIS INI`, `STNK`, dan denda `15.000`.
       - Verifikasi jalur `rawEscPosBase64`: decode menghasilkan byte persis identik dengan buffer asli tanpa tambahan byte lain.
    2. **Test 2 — Integrasi `lanTransport.js` -> `simulator.js` (`127.0.0.1`):**
       - Jalankan `createSimulatorServer({ host: '127.0.0.1', port: 0, silent: true })` (gunakan port ephemeral atau `9100` dengan fallback jika sibuk, lalu pastikan test juga menguji `127.0.0.1:9100` bila bebas).
       - Kirim buffer dari `buildTicketBuffer({ ticket_number: '120042', site_name: 'PARKIR WISATA' })` via `sendRawToTcp`.
       - Pastikan simulator menerima tepat 1 job, mengekstrak `parsed.primaryQrCode === '120042'`, mendeteksi `parsed.hasAutoCutter === true`, dan memuat teks `PARKIR WISATA`.
    3. **Test 3 — Skenario Fail-Safe Cetak-Baru-Buka (Simulator Mati -> HTTP 502 & Portal TIDAK Terbuka):**
       - Buat mock Arduino dengan pencatat `sentCommands = []` dan `connected = true`.
       - Jalankan `createBridgeServer` pada port ephemeral dengan `printerMode: 'simulator'` mengarah ke port TCP yang sudah dipastikan mati/tertutup (`simulatorPort` dari server yang baru saja ditutup).
       - Kirim `POST /api/entry/print-and-open` dengan `{ ticket_number: '120099' }`.
       - Assert: HTTP status === `502`, response JSON `ok === false` dan `gateOpened === false`, serta **`sentCommands.length === 0`** (perintah `OPEN_ENTRY` TIDAK pernah terkirim!).
    4. **Test 4 — Skenario Sukses Cetak-Baru-Buka & Alias Gate + Config Persistence + CORS/PNA:**
       - Nyalakan simulator, kirim `POST /api/entry/print-and-open` dengan `{ ticket_number: '120100' }` -> assert HTTP `200`, simulator menerima QR `'120100'` + auto-cutter, dan `sentCommands` menerima `'OPEN_ENTRY'`.
       - Uji `POST /open-entry` dan `POST /open-exit` -> assert `sentCommands` bertambah `'OPEN_ENTRY'` dan `'OPEN_EXIT'`.
       - Uji `POST /api/config/printer` mengubah ke `lan` (`192.168.1.210:9100`) -> assert HTTP `200` dan file config sementara tersimpan permanen; uji mode invalid (`printerMode: 'invalid'`) -> assert HTTP `400`.
       - Uji header CORS & `Access-Control-Allow-Private-Network: true` dengan header `Origin: https://nomor-parkir.pages.dev`.
    5. **Test 5 — Endpoint `GET /api/status` dan `GET /api/printers/usb`:**
       - Assert `GET /api/status` mengembalikan HTTP `200` JSON valid berisi `bridge`, `arduino`, `printer`, dan `wsClients`.
       - Assert `GET /api/printers/usb` mengembalikan HTTP `200` JSON valid berisi `{ ok: true, printers: [...] }` (`Array.isArray(json.printers) === true`).
       - Assert `GET /` mengembalikan HTTP `200` dengan `text/html` berisi Panel Uji Meja.
    6. Jalankan `npm test` di dalam `hardware-bridge/` dan verifikasi root proyek (`npm run typecheck` dan `npm run build`).
    AVOID: Mengubah `hardware-bridge/config.json` yang di-commit saat test berjalan atau mengandalkan Arduino fisik pada automated test because test harus deterministik dan bersih di mesin CI/lokal mana pun.
  </action>
  <verify>Push-Location hardware-bridge; npm test; $bridgeExit = $LASTEXITCODE; Pop-Location; if ($bridgeExit -ne 0) { exit $bridgeExit }; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build</verify>
  <done>Seluruh test di `hardware-bridge/test/bridge.test.js` lulus 100% (ESC/POS QR + auto-cutter, simulator TCP, fail-safe HTTP 502 tanpa `OPEN_ENTRY`, sukses cetak+buka, `/api/status`, `/api/printers/usb`, `/api/config/printer`, CORS/PNA) dan root `npm run typecheck` serta `npm run build` tetap lulus tanpa error.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `hardware-bridge/src/bridge.js` menyajikan seluruh endpoint REST, WebSocket, CORS + PNA, dan fail-safe HTTP 502
- [ ] `start-bridge.bat`, `start-simulator.bat`, dan `README.md` tersedia dan akurat untuk Windows
- [ ] `npm test` di dalam `hardware-bridge/` lulus seluruh skenario wajib
- [ ] Root `npm run typecheck` dan `npm run build` tetap lulus tanpa error dan tanpa perubahan di kode utama
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
