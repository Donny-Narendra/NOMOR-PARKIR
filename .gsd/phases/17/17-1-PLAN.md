---
phase: 17
plan: 1
wave: 1
depends_on: []
files_modified:
  - hardware-bridge/src/escpos.js
  - hardware-bridge/src/simulator.js
  - hardware-bridge/src/bridge.js
  - hardware-bridge/test/bridge.test.js
autonomous: true
user_setup: []

must_haves:
  truths:
    - "hardware-bridge/src/escpos.js mendukung parameter opsional barcodeMode ('qr' default, 'code128', atau 'both') dengan perintah ESC/POS native Barcode Code 128 (GS k 73 Code Set B) untuk 6 digit nomor karcis"
    - "hardware-bridge/src/escpos.js menerima field payload camelCase maupun snake_case (ticketNumber/ticket_number, entryTime/entry_time, siteName/site_name, footerMessage/footer_message, lostTicketFine/lost_ticket_fine, isReprint/reprintTime) sambil mempertahankan passthrough rawEscPosBase64 tanpa modifikasi"
    - "hardware-bridge/src/simulator.js mem-parse perintah Code 128 (GS k 73) dan parameter GS h / GS w / GS H ke primaryBarcode tanpa merusak teks ASCII yang diekstrak"
    - "hardware-bridge/src/bridge.js menyediakan POST /api/printer/print (cetak saja tanpa membuka portal) dan POST /api/printer/test yang meneruskan barcodeMode, serta header CORS & Access-Control-Allow-Private-Network: true untuk http://localhost:*, http://127.0.0.1:*, dan https://nomor-parkir.pages.dev"
    - "Seluruh suite uji otomatis (npm test di hardware-bridge/) lulus 100%"
  artifacts:
    - "hardware-bridge/src/escpos.js mengekspor buildCode128Buffer, normalizeBarcodeMode, dan buildTicketBuffer dengan dukungan barcodeMode"
    - "hardware-bridge/src/simulator.js mengekstrak barcodes & primaryBarcode pada parseEscPosBuffer"
    - "hardware-bridge/test/bridge.test.js mencakup uji Code 128, both, POST /api/printer/print (sukses & 502), dan CORS + Private Network Access"
  key_links:
    - "hardware-bridge/src/escpos.js selaras dengan payload terstruktur yang dikirim src/services/hardwareBridgeClient.ts pada Mode 3 dan cetak ulang"
---

# Plan 17.1: Dukungan Barcode 1D (Code 128), Kompatibilitas Payload & Uji Print-Only/CORS di `hardware-bridge/`

<objective>
Memperbarui ringan layanan lokal `hardware-bridge/` agar 100% kompatibel dengan frontend Mode Bisnis 3 (`AUTO_GATE_BRIDGE`) dan konfigurasi printer `HARDWARE_BRIDGE`, meliputi perintah ESC/POS native Barcode **Code 128** (`GS k 73`), parameter `barcodeMode` (`'qr'` | `'code128'` | `'both'`), kompatibilitas payload camelCase/snake_case, parser Code 128 di simulator TCP 9100, serta pengujian otomatis `POST /api/printer/print` dan header CORS + Private Network Access.

Purpose: Memastikan karcis dari Local Hardware Bridge dapat dipindai baik oleh scanner 2D/kamera HP (QR Code) maupun scanner laser 1D (Code 128), serta endpoint cetak ulang (`POST /api/printer/print`) dan akses lintas origin dari `https://nomor-parkir.pages.dev` & `localhost` teruji otomatis.
Output: Pembaruan `hardware-bridge/src/escpos.js`, `hardware-bridge/src/simulator.js`, `hardware-bridge/src/bridge.js`, dan `hardware-bridge/test/bridge.test.js`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- hardware-bridge/src/escpos.js
- hardware-bridge/src/simulator.js
- hardware-bridge/src/bridge.js
- hardware-bridge/test/bridge.test.js
</context>

<tasks>

<task type="auto">
  <name>Tambah ESC/POS Code 128 (GS k 73), barcodeMode & dukungan payload frontend di escpos.js + parser di simulator.js</name>
  <files>hardware-bridge/src/escpos.js, hardware-bridge/src/simulator.js</files>
  <action>
    1. Perbarui `hardware-bridge/src/escpos.js`:
       - Tambahkan helper `normalizeBarcodeMode(rawMode)` yang mengembalikan `'code128'`, `'both'`, atau `'qr'` (default `'qr'` untuk nilai kosong/tidak dikenal).
       - Tambahkan helper `buildCode128Buffer(data)`:
         * Sanitasi `data` menjadi ASCII bersih (fallback `'000000'`), konversi ke `payloadBytes = Buffer.from(normalized, 'ascii')`.
         * Susun urutan byte ESC/POS native Code 128:
           - `GS h 80` (`[0x1d, 0x68, 0x50]` — tinggi barcode 80 dots)
           - `GS w 2` (`[0x1d, 0x77, 0x02]` — lebar modul 2 dots, pas untuk kertas thermal 58mm)
           - `GS H 0` (`[0x1d, 0x48, 0x00]` — HRI off karena nomor karcis 6 digit sudah tercetak ekstra besar tepat di atasnya)
           - `GS k 73` (`0x49`) dengan Code Set B (`{B` = `0x7b, 0x42`): `Buffer.from([0x1d, 0x6b, 0x49, payloadBytes.length + 2, 0x7b, 0x42])` diikuti `payloadBytes`.
       - Perbarui `buildTicketBuffer(payload, defaults = {})` (Jalur B — objek data karcis):
         * Terima field camelCase DAN snake_case agar kompatibel dengan frontend baru maupun pemanggil lama:
           - `ticketNumber ?? ticket_number`
           - `siteName ?? site_name`
           - `entryTime ?? entry_time`
           - `vehicleName ?? vehicle_name`
           - `rateText ?? rate_text`
           - `footerMessage ?? footer_message`
           - `lostTicketFine ?? lost_ticket_fine`
           - `barcodeMode ?? barcode_mode` (fallback `opts.barcodeMode ?? 'qr'`)
           - `isReprint ?? is_reprint`, `reprintTime ?? reprint_time`
         * Jika `isReprint === true`, cetak baris bold `*** [CETAK ULANG / DUPLIKAT] ***` di bawah subjudul dan baris `Dicetak ulang: {reprintTime}` (jika tersedia) di atas footer.
         * Pada blok kode pindai di bawah Hero 6 digit:
           - `'qr'`: cetak `buildQrCodeBuffer(ticketNumber, 6)` + `\n`
           - `'code128'`: cetak `buildCode128Buffer(ticketNumber)` + `\n`
           - `'both'`: cetak `buildQrCodeBuffer(ticketNumber, 6)` + `\n` + `buildCode128Buffer(ticketNumber)` + `\n`
         * Jika `footerMessage` tersedia dan tidak kosong, cetak baris footer tersebut di bagian bawah sebelum `FEED_4` + `AUTO_CUTTER`.
       - Ekspor `buildCode128Buffer` dan `normalizeBarcodeMode` bersama ekspor yang sudah ada.
    2. Perbarui `hardware-bridge/src/simulator.js`:
       - Tambahkan `0x48` (`GS H n`), `0x68` (`GS h n`), dan `0x77` (`GS w n`) ke `GS_THREE_BYTE_CMDS`.
       - Di `parseEscPosBuffer(buffer)`, tangani `GS k 73 n ...` (`byte === 0x1d && buf[i + 1] === 0x6b && buf[i + 2] === 0x49`): baca panjang `len = buf[i + 3]`, ambil slice `buf.subarray(i + 4, Math.min(buf.length, i + 4 + len))`, lepaskan awalan Code Set (`{A`/`{B`/`{C`, yaitu `0x7b` + `0x41|0x42|0x43`) bila ada, simpan teks ASCII ke array `barcodes`, lalu lompati `4 + len` byte agar tidak mencemari `rawText`.
       - Kembalikan `barcodes` dan `primaryBarcode: barcodes[0] || null` di hasil `parseEscPosBuffer`, dan tampilkan baris `| [BARCODE CODE128]: {primaryBarcode}` di `formatReceiptPreview` saat `primaryBarcode` terdeteksi.
    AVOID: Mengubah perilaku Jalur A (`rawEscPosBase64` passthrough) atau mengubah default `barcodeMode = 'qr'` because suite uji Phase 16 dan `desktop-app` bergantung pada kedua jalur tersebut.
  </action>
  <verify>node -e "const { buildTicketBuffer } = require('./hardware-bridge/src/escpos'); const { parseEscPosBuffer } = require('./hardware-bridge/src/simulator'); const b1 = buildTicketBuffer({ ticketNumber: '390005', barcodeMode: 'code128', siteName: 'PARKIR WISATA' }); const p1 = parseEscPosBuffer(b1); const b2 = buildTicketBuffer({ ticketNumber: '390005', barcodeMode: 'both' }); const p2 = parseEscPosBuffer(b2); if (p1.primaryBarcode !== '390005' || p1.primaryQrCode !== null) process.exit(1); if (p2.primaryBarcode !== '390005' || p2.primaryQrCode !== '390005') process.exit(1); console.log('CODE128_SIM_OK');"</verify>
  <done>`hardware-bridge/src/escpos.js` menghasilkan byte Code 128 (`0x1D 0x6B 0x49 ... 0x7B 0x42`) untuk `'code128'` & `'both'`, mendukung field camelCase/snake_case & reprint, serta `simulator.js` mengekstrak `primaryBarcode` dan `primaryQrCode` dengan akurat.</done>
</task>

<task type="auto">
  <name>Pastikan endpoint print-only, test print & CORS/PNA di bridge.js serta lengkapi suite uji otomatis</name>
  <files>hardware-bridge/src/bridge.js, hardware-bridge/test/bridge.test.js</files>
  <action>
    1. Periksa dan sempurnakan `hardware-bridge/src/bridge.js`:
       - Pastikan `POST /api/printer/test` menerima parameter opsional `barcodeMode`, `siteName`/`site_name`, `footerMessage`/`footer_message`, dan `ticketNumber`/`ticket_number` dari body JSON, lalu meneruskannya ke `printTicketFn` tanpa memicu Arduino.
       - Pastikan `POST /api/printer/print` mendukung objek karcis (termasuk `barcodeMode`, `isReprint`, `reprintTime`) maupun `rawEscPosBase64`, hanya mencetak tanpa memicu Arduino, dan mengembalikan HTTP `502` bila printer gagal.
       - Pastikan `isAllowedOrigin` & `applyCorsHeaders` mengizinkan `http://localhost:*`, `http://127.0.0.1:*`, `https://nomor-parkir.pages.dev`, serta `https://*.nomor-parkir.pages.dev` lengkap dengan `Access-Control-Allow-Private-Network: true`.
    2. Lengkapi `hardware-bridge/test/bridge.test.js` dengan kasus uji baru:
       - Uji `buildTicketBuffer` & `simulator.js` untuk `barcodeMode: 'code128'` dan `barcodeMode: 'both'` (`primaryBarcode === '390005'`, `primaryQrCode`, dan `hasAutoCutter === true`).
       - Uji `POST /api/printer/print` dengan payload camelCase + `barcodeMode: 'both'` + `isReprint: true`: kembalikan `200 { ok: true, printed: true }`, simulator menerima karcis dengan label `[CETAK ULANG / DUPLIKAT]`, dan `mockArduino.sentCommands.length === 0`.
       - Uji `POST /api/printer/print` saat simulator mati: kembalikan HTTP `502` dan `mockArduino.sentCommands.length === 0`.
       - Uji preflight `OPTIONS` dan request `POST` dengan header `Origin: https://nomor-parkir.pages.dev` dan `Origin: http://localhost:5173` memastikan `Access-Control-Allow-Origin` & `Access-Control-Allow-Private-Network: true` terpasang.
    AVOID: Memodifikasi `hardware-bridge/config.json` secara permanen saat test berjalan (selalu gunakan `createTempConfig`) because status working tree harus tetap bersih.
  </action>
  <verify>Push-Location hardware-bridge; npm test; $code = $LASTEXITCODE; Pop-Location; if ($code -ne 0) { exit $code }</verify>
  <done>Seluruh uji lama maupun baru di `hardware-bridge/test/bridge.test.js` lulus 100% (exit code 0).</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `hardware-bridge/src/escpos.js` mendukung `barcodeMode` (`'qr'`, `'code128'`, `'both'`) dan payload camelCase/snake_case tanpa merusak `rawEscPosBase64`
- [ ] `hardware-bridge/src/simulator.js` mem-parse Code 128 (`GS k 73`) ke `primaryBarcode`
- [ ] `POST /api/printer/print`, `POST /api/printer/test`, serta CORS + `Access-Control-Allow-Private-Network: true` terverifikasi di `hardware-bridge/test/bridge.test.js`
- [ ] `npm test` di `hardware-bridge/` lulus 100%
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
