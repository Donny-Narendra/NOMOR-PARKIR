---
phase: 16
plan: 1
wave: 1
depends_on: []
files_modified:
  - .gitignore
  - hardware-bridge/package.json
  - hardware-bridge/config.json
  - hardware-bridge/src/escpos.js
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Seluruh paket dan dependensi hardware-bridge terisolasi di hardware-bridge/ dengan package.json tersendiri dan hardware-bridge/node_modules/ diabaikan oleh .gitignore"
    - "npm install di dalam hardware-bridge/ berhasil tanpa error kompilasi native C++ pada Windows"
    - "Build utama Cloudflare Pages di root (npm run typecheck dan npm run build) tetap lulus tanpa perubahan apa pun pada kode frontend/backend utama"
    - "hardware-bridge/src/escpos.js mendukung passthrough payload.rawEscPosBase64 maupun pembentukan buffer ESC/POS lengkap dari objek data karcis termasuk QR Code 6 digit (GS ( k Model 2 modul 6 EC-M) dan Auto-Cutter (ESC d 4 + GS V 66 0)"
  artifacts:
    - ".gitignore memuat baris hardware-bridge/node_modules/"
    - "hardware-bridge/package.json mendefinisikan dependensi serialport dan ws serta npm scripts bridge, simulator, dan test"
    - "hardware-bridge/config.json menyimpan seluruh 14 field konfigurasi default sesuai spesifikasi"
    - "hardware-bridge/src/escpos.js mengekspor buildTicketBuffer, buildQrCodeBuffer, dan fungsi utilitas format ESC/POS sebagai satu-satunya sumber ESC/POS"
  key_links:
    - "hardware-bridge/src/escpos.js selaras dengan konvensi ESC/POS QR Code di src/utils/escposBuilder.ts sehingga rawEscPosBase64 dan ticket object sama-sama kompatibel untuk printer USB, LAN, dan Simulator"
---

# Plan 16.1: Fondasi Isolasi `hardware-bridge/`, Konfigurasi Default & Modul Tunggal ESC/POS

<objective>
Menyiapkan fondasi proyek terisolasi `hardware-bridge/` (termasuk `.gitignore`, `package.json`, instalasi dependensi Windows-safe, dan `config.json`) serta membangun satu sumber modul pembentuk buffer ESC/POS (`hardware-bridge/src/escpos.js`) yang akan digunakan bersama oleh seluruh jalur transport printer (`usb`, `lan`, `simulator`).

Purpose: Memastikan pemisahan total dari proyek Cloudflare Pages utama sekaligus menetapkan kontrak byte ESC/POS tunggal agar tata letak struk, QR Code 6 digit, dan perintah *auto-cutter* 100% identik antara Printer Thermal USB, Printer Thermal LAN, dan Simulator TCP 9100.
Output: Pembaruan `.gitignore`, pembuatan `hardware-bridge/package.json`, `hardware-bridge/config.json`, instalasi `hardware-bridge/node_modules/`, dan `hardware-bridge/src/escpos.js`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- .gitignore
- src/utils/escposBuilder.ts
</context>

<tasks>

<task type="auto">
  <name>Isolasi folder hardware-bridge/, konfigurasi package.json & config.json, dan instal dependensi</name>
  <files>.gitignore, hardware-bridge/package.json, hardware-bridge/config.json</files>
  <action>
    1. Perbarui `.gitignore` di root proyek dengan menambahkan entri `hardware-bridge/node_modules/` (tanpa mengubah baris lain yang sudah ada).
    2. Buat `hardware-bridge/package.json` menggunakan `"type": "commonjs"` (agar interop dengan `serialport` dan `ws` di Windows 100% bebas quirk ESM):
       - `"name": "nomor-parkir-hardware-bridge"`, `"version": "1.0.0"`, `"private": true`
       - `"scripts"`:
         * `"bridge": "node src/bridge.js"`
         * `"simulator": "node src/simulator.js"`
         * `"test": "node --test test/bridge.test.js"`
       - `"dependencies"`: `"serialport": "^13.0.0"`, `"ws": "^8.18.0"` (atau versi stabil terbaru yang menyediakan prebuilt binary Windows tanpa kompilasi C++ `node-gyp`).
    3. Buat `hardware-bridge/config.json` dengan isi default persis sesuai spesifikasi:
       ```json
       {
         "bridgePort": 3001,
         "arduinoPort": "COM3",
         "arduinoBaudRate": 115200,
         "autoDetectArduino": true,
         "reconnectIntervalMs": 3000,
         "printerMode": "usb",
         "usbPrinterName": "",
         "lanPrinterHost": "192.168.1.200",
         "lanPrinterPort": 9100,
         "simulatorHost": "127.0.0.1",
         "simulatorPort": 9100,
         "printerTimeoutMs": 3000,
         "siteName": "PARKIR WISATA",
         "lostTicketFine": 0
       }
       ```
    4. Jalankan `npm install` di dalam folder `hardware-bridge/`.
    AVOID: Memodifikasi `package.json`, `tsconfig.json`, `src/`, atau `functions/` di root proyek utama, dan hindari menambahkan paket printer USB berbasis native C++ (`usb`, `node-thermal-printer`, `printer`) because rawan gagal kompilasi `node-gyp` di Windows dan bentrok dengan driver standar Windows.
  </action>
  <verify>Push-Location hardware-bridge; npm install; node -e "const sp = require('serialport'); const ws = require('ws'); console.log(typeof sp.SerialPort, typeof sp.ReadlineParser, typeof ws.WebSocketServer)"; Pop-Location</verify>
  <done>`.gitignore` memuat `hardware-bridge/node_modules/`, `hardware-bridge/config.json` memiliki seluruh 14 field default, dan `npm install` di `hardware-bridge/` sukses memuat `SerialPort`, `ReadlineParser`, dan `WebSocketServer` tanpa error kompilasi native.</done>
</task>

<task type="auto">
  <name>Implementasikan modul tunggal ESC/POS & QR Code 6 digit (src/escpos.js)</name>
  <files>hardware-bridge/src/escpos.js</files>
  <action>
    Buat `hardware-bridge/src/escpos.js` sebagai satu-satunya pembentuk buffer ESC/POS untuk seluruh jalur printer (`usb`, `lan`, `simulator`):
    1. Definisikan konstanta byte ESC/POS eksplisit:
       - `ESC_INIT = Buffer.from([0x1b, 0x40])` (`ESC @`)
       - `ALIGN_LEFT = Buffer.from([0x1b, 0x61, 0x00])`
       - `ALIGN_CENTER = Buffer.from([0x1b, 0x61, 0x01])` (`ESC a 1`)
       - `BOLD_ON = Buffer.from([0x1b, 0x45, 0x01])`
       - `BOLD_OFF = Buffer.from([0x1b, 0x45, 0x00])`
       - `SIZE_NORMAL = Buffer.from([0x1d, 0x21, 0x00])`
       - `SIZE_DOUBLE = Buffer.from([0x1d, 0x21, 0x11])` (double width + double height untuk nama lokasi)
       - `SIZE_HERO = Buffer.from([0x1d, 0x21, 0x22])` (ekstra besar 3x3 untuk Hero Block nomor karcis 6 digit)
       - `FEED_4 = Buffer.from([0x1b, 0x64, 0x04])` (`ESC d 4`)
       - `AUTO_CUTTER = Buffer.from([0x1d, 0x56, 0x42, 0x00])` (`GS V 66 0` — 66 desimal = `0x42`)
    2. Implementasikan helper `buildQrCodeBuffer(data, moduleSize = 6)`:
       - Sanitasi `data` ke ASCII bersih (fallback `'000000'`).
       - Susun urutan perintah Native ESC/POS `GS ( k`:
         * Model 2: `[0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]`
         * Ukuran modul `6`: `[0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize]`
         * Error Correction Level M (`0x31`): `[0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]`
         * Store data: `storeLen = payloadBytes.length + 3`, `pL = storeLen & 0xff`, `pH = (storeLen >> 8) & 0xff`, header `[0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]` diikuti `payloadBytes`
         * Print QR: `[0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]`
    3. Implementasikan helper `formatEntryTimeWib(input)` yang mengubah `Date` atau ISO timestamp (atau `new Date()` bila kosong) menjadi format `DD/MM/YY HH.mm WIB` (zona Asia/Jakarta UTC+7), sambil meneruskan apa adanya jika `input` sudah berbentuk string terformat non-ISO.
    4. Implementasikan `buildTicketBuffer(payload, defaults = {})` yang mendukung 2 jalur input:
       - **Jalur A (`payload.rawEscPosBase64`):** Jika `typeof payload?.rawEscPosBase64 === 'string' && payload.rawEscPosBase64.trim().length > 0`, validasi string Base64 dan decode langsung `Buffer.from(cleaned, 'base64')` (lempar Error jika hasil decode kosong atau tidak valid), lalu kembalikan apa adanya tanpa modifikasi.
       - **Jalur B (Objek data karcis):** Baca `ticket_number` (wajib/fallback `'000000'`), `site_name` (default `defaults.siteName || 'PARKIR WISATA'`), `entry_time` (`formatEntryTimeWib`), `vehicle_name` (default `'Ditentukan di Keluar'`), `rate_text` (default `'Tarif sesuai jenis kendaraan di keluar'`), dan `lost_ticket_fine` (default `Number(defaults.lostTicketFine) || 0`). Susun urutan byte:
         1. `ESC @` + `ESC a 1` (rata tengah)
         2. Nama lokasi (`SIZE_DOUBLE` + `BOLD_ON`), lalu reset `SIZE_NORMAL` + `BOLD_OFF`, subjudul `KARCIS PARKIR MASUK`, pemisah `================================`
         3. Label `NO. KARCIS`, Hero Block `ticket_number` (`SIZE_HERO` `GS ! 0x22` + `BOLD_ON`), reset `SIZE_NORMAL` + `BOLD_OFF`
         4. `buildQrCodeBuffer(ticketNumber, 6)` + newline + pemisah `================================`
         5. Detail rata tengah/kiri rapi: `Masuk: {DD/MM/YY HH.mm WIB}`, `Jenis: {vehicle_name}`, `Tarif: {rate_text}`, pemisah `--------------------------------`
         6. Footer rata tengah + `BOLD_ON`: `SIMPAN KARCIS INI`, `KARCIS HILANG WAJIB TUNJUKKAN STNK`, dan bila `lost_ticket_fine > 0` tambahkan baris `DENDA KARCIS HILANG: Rp {formatted}`, lalu `BOLD_OFF`
         7. `FEED_4` (`ESC d 4`) + `AUTO_CUTTER` (`GS V 66 0`)
    5. Ekspor `{ buildTicketBuffer, buildQrCodeBuffer, formatEntryTimeWib, formatRupiah, sanitizeAscii, ESC_POS }`.
    AVOID: Mengirim karakter non-ASCII mentah (seperti em-dash atau simbol Unicode) ke printer thermal because printer ESC/POS standar memetakan byte > `0x7F` menjadi karakter acak/CJK.
  </action>
  <verify>node -e "const { buildTicketBuffer } = require('./hardware-bridge/src/escpos'); const buf = buildTicketBuffer({ ticket_number: '119999', site_name: 'PARKIR WISATA', lost_ticket_fine: 10000 }); const hasQr = buf.includes(Buffer.from([0x1d, 0x28, 0x6b])); const hasHero = buf.includes(Buffer.from([0x1d, 0x21, 0x22])); const hasCut = buf.includes(Buffer.from([0x1d, 0x56, 0x42, 0x00])); const raw = buildTicketBuffer({ rawEscPosBase64: Buffer.from([0x1b, 0x40, 0x41]).toString('base64') }); if (!hasQr || !hasHero || !hasCut || raw.length !== 3) process.exit(1); console.log('ESCPOS_OK', buf.length);"; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build</verify>
  <done>`hardware-bridge/src/escpos.js` menghasilkan byte Hero `0x1D 0x21 0x22`, QR Code `0x1D 0x28 0x6B` (Model 2 modul 6 EC-M), Auto-Cutter `0x1D 0x56 0x42 0x00`, mendukung passthrough `rawEscPosBase64`, dan root `npm run typecheck && npm run build` tetap lulus tanpa error.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `.gitignore` berisi `hardware-bridge/node_modules/`
- [ ] `hardware-bridge/package.json` dan `hardware-bridge/config.json` sesuai spesifikasi serta `npm install` sukses tanpa kompilasi native
- [ ] `hardware-bridge/src/escpos.js` lulus pengecekan byte QR Code, Hero, Auto-Cutter, dan `rawEscPosBase64`
- [ ] Root `npm run typecheck` dan `npm run build` lulus tanpa error dan tanpa perubahan di kode aplikasi utama
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
