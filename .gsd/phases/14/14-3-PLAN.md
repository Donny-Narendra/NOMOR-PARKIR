---
phase: 14
plan: 3
wave: 2
depends_on: ["14.1"]
files_modified:
  - package.json
  - package-lock.json
  - src/utils/qrCodeSvg.ts
  - src/utils/escposBuilder.ts
  - src/lib/thermalEscPos.ts
  - src/lib/printer.ts
  - tests/escposRawbt.test.ts
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Hero Block Nomor Karcis 6 digit ekstra besar dipertahankan utuh di semua output cetak."
    - "ESC/POS (escposBuilder.ts untuk WebUSB, Bluetooth, & RawBT) menyisipkan perintah native ESC/POS QR Code (GS ( k = 0x1D 0x28 0x6B, Model 2, module size 5–6, Error Correction M) rata tengah tepat di bawah angka 6 digit."
    - "Browser Print (@media print di src/lib/printer.ts) merender QR Code 6 digit SVG hitam-putih tajam secara 100% offline tanpa request internet eksternal."
    - "Format karcis menyesuaikan sumber: STAFF menampilkan Plat/Jenis/Tarif; DISPENSER Opsi A menyembunyikan Plat kosong, menampilkan Jenis: Ditentukan di Keluar & Tarif sesuai kendaraan di pintu keluar; DISPENSER Opsi B menyembunyikan Plat kosong & menampilkan Jenis + Tarif Flat jalur; karcis Dispenser memiliki footer peringatan tebal + denda hilang otomatis jika lostTicketFine > 0."
    - "Unit test otomatis (npm run test:printer) memverifikasi byte QR ESC/POS (0x1D, 0x28, 0x6B), format STAFF vs DISPENSER Opsi A/B, denda karcis hilang, dan SVG QR offline."
  artifacts:
    - "src/utils/qrCodeSvg.ts"
    - "src/utils/escposBuilder.ts"
    - "src/lib/printer.ts"
    - "tests/escposRawbt.test.ts"
  key_links:
    - "src/lib/printer.ts memanggil buildQrCodeSvgString() dari src/utils/qrCodeSvg.ts saat merender HTML Browser Print."
    - "src/lib/thermalEscPos.ts dan src/utils/rawbtPrinter.ts mewarisi payload hybrid EscPosTicketPayload dari src/utils/escposBuilder.ts."
---

# Plan 14.3: Cetak Karcis Hybrid + QR Code 6 Digit (ESC/POS, RawBT, & Browser Print)

<objective>
Meningkatkan seluruh jalur cetak karcis NOMOR-PARKIR (ESC/POS untuk WebUSB/Web Bluetooth/RawBT dan Browser Print `@media print`) agar menyertakan QR Code 6 digit tepat di bawah Hero Block nomor karcis secara 100% offline, serta menyesuaikan tata letak detail & peringatan footer untuk karcis **Petugas (`STAFF`)**, **Dispenser Opsi A (Umum)**, dan **Dispenser Opsi B (Jalur Terkunci)**.

Purpose: Mempercepat scan karcis 6 digit di Pintu Keluar menggunakan barcode/QR scanner, bekerja 100% offline di printer thermal 58mm/80mm maupun Browser Print, dan menampilkan informasi hukum/tarif yang jelas bagi pengunjung dispenser mandiri.
Output: Library QR offline lokal (`qrcode` + `src/utils/qrCodeSvg.ts`), builder ESC/POS native `GS ( k`, HTML Browser Print hybrid, dan unit test lengkap di `tests/escposRawbt.test.ts`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `package.json`
- `src/utils/escposBuilder.ts`
- `src/lib/thermalEscPos.ts`
- `src/lib/printer.ts`
- `src/utils/rawbtPrinter.ts`
- `tests/escposRawbt.test.ts`
- `scripts/run-printer-tests.mjs`
</context>

<tasks>

<task type="auto">
  <name>Install library QR lokal dan buat helper offline src/utils/qrCodeSvg.ts</name>
  <files>
    package.json
    package-lock.json
    src/utils/qrCodeSvg.ts
  </files>
  <action>
    1. Install paket QR ringan lokal tanpa panggilan internet:
       `npm install qrcode` dan `npm install -D @types/qrcode`.
    2. Buat file `src/utils/qrCodeSvg.ts` (strict TypeScript, 0 `any`) yang bekerja **sinkron** di Browser maupun Node.js (untuk unit test & HTML string `@media print`):
       - Import `QRCode` dari `'qrcode'`.
       - Gunakan `QRCode.create(normalizedContent, { errorCorrectionLevel: 'M' })` untuk mendapatkan matriks modul (`modules.size` dan `modules.get(row, col)`).
       - Ekspor `buildQrCodeSvgString(content: string, pixelSize = 112): string`:
         - Normalisasi `content.trim()` (fallback `'000000'` jika kosong).
         - Gunakan `quietZone = 2` modul putih di sekeliling QR agar mudah dibaca scanner thermal.
         - Bangun satu elemen `<path fill="#000000" d="..."/>` di atas `<rect width="..." height="..." fill="#FFFFFF"/>` di dalam `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 N N" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges" role="img" aria-label="QR Karcis ${escaped}">`.
       - Ekspor `formatEntryDateTimeWib2DigitYear(isoOrDate: string | Date): string` (format `DD/MM/YY HH.mm WIB`, misal `10/12/26 15.30 WIB`) agar seragam antara Kiosk Dispenser, Pos Petugas, dan Preview.

    AVOID: Menggunakan `<img src="https://api.qrserver.com/...">` atau API eksternal apa pun (melanggar aturan 100% offline), serta menghindari generator async canvas yang bisa menimbulkan race condition sebelum `iframe.contentWindow.print()`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    Paket `qrcode` & `@types/qrcode` terpasang dan `src/utils/qrCodeSvg.ts` menghasilkan inline SVG hitam-putih tajam secara sinkron 100% offline.
  </done>
</task>

<task type="auto">
  <name>Tambahkan ESC/POS QR Code native (GS ( k) dan format Hybrid di escposBuilder.ts</name>
  <files>
    src/utils/escposBuilder.ts
    src/lib/thermalEscPos.ts
  </files>
  <action>
    1. Perbarui `EscPosTicketPayload` di `src/utils/escposBuilder.ts`:
       - `plateNumber?: string | null;` (opsional/nullable untuk Dispenser)
       - `vehicleName?: string | null;` (opsional/nullable untuk Dispenser Opsi A)
       - `entrySource?: EntrySource;` (default `'STAFF'`)
       - `isGeneralDispenser?: boolean;` (`true` bila Dispenser Opsi A `vehicle_type_id === null`)
       - `lostTicketFine?: number;` (nominal denda karcis hilang global jika `> 0`)

    2. Tambahkan helper & konstanta ESC/POS QR Code native di `src/utils/escposBuilder.ts`:
       - `export function buildEscPosQrCodeBytes(data: string, moduleSize: 5 | 6): Uint8Array`
       - Urutan standar ESC/POS `GS ( k` (`0x1D, 0x28, 0x6B`):
         1. Select Model 2: `[0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]`
         2. Set Module Size (`5` untuk `58mm`, `6` untuk `80mm`): `[0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize]`
         3. Set Error Correction Level M (`0x31`): `[0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]`
         4. Store QR Data: `len = payloadBytes.length + 3`, `pL = len & 0xff`, `pH = (len >> 8) & 0xff`, `[0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30, ...payloadBytes]`
         5. Print QR Code: `[0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]`
       - Sisipkan `buildEscPosQrCodeBytes(sanitizedTicketNumber, options.paperWidth === '80mm' ? 6 : 5)` rata tengah tepat di bawah angka 6 digit Hero Block (sebelum garis `doubleDivider` penutup Hero Block).

    3. Terapkan format tampilan berdasarkan sumber (`entrySource`):
       - Tentukan `const isDispenser = ticket.entrySource === 'DISPENSER';`
       - Tentukan `const isGeneralOptionA = isDispenser && (ticket.isGeneralDispenser === true || !ticket.vehicleName || ticket.vehicleName.trim().length === 0);`
       - **Blok Detail**:
         - Jika `!isDispenser` (mode `STAFF`): tetap cetak baris `Plat Nomor` (bold), `Kendaraan`, dan `Jam Masuk` persis seperti sebelumnya (0 regresi untuk tes lama!).
         - Jika `isDispenser`:
           - Sembunyikan baris `Plat Nomor` jika `ticket.plateNumber` kosong/`null`.
           - Jika `isGeneralOptionA`: cetak `formatKeyValueLine('Jenis', 'Ditentukan di Keluar', width)`.
           - Jika Opsi B (`!isGeneralOptionA`): cetak `formatKeyValueLine('Kendaraan', ticket.vehicleName!.trim(), width)`.
           - Selalu cetak `formatKeyValueLine('Jam Masuk', ticket.entryTimeFormatted, width)`.
       - **Blok Tarif**:
         - Jika `isGeneralOptionA` (dan bukan VIP): cetak bold rata tengah atau baris jelas `Tarif sesuai kendaraan di pintu keluar` (di-wrap sesuai lebar `width` agar rapi di 58mm & 80mm).
         - Jika `STAFF` atau Dispenser Opsi B: cetak `TARIF` + `GRATIS / VIP` atau `formatRupiahPlain(ticket.amount)` seperti biasa.
       - **Blok Footer**:
         - Jika `isDispenser`: sebelum `footerText`, cetak baris peringatan tebal (`ESC_POS_BOLD_ON` ... `ESC_POS_BOLD_OFF`, rata tengah, wrap `width`):
           `SIMPAN KARCIS INI * KARCIS HILANG WAJIB TUNJUKKAN STNK` (atau gunakan pemisah `•` yang otomatis disanitasi ke `*`/`-`, lebih jelas pakai `-` atau `*` ASCII murni!).
           Jika `typeof ticket.lostTicketFine === 'number' && ticket.lostTicketFine > 0`, cetak baris tambahan bold: `DENDA KARCIS HILANG: ${formatRupiahPlain(ticket.lostTicketFine)}`.

    4. Pastikan `src/lib/thermalEscPos.ts` mengekspor ulang tipe yang diperbarui tanpa error.

    AVOID: Merusak assertion test lama di `tests/escposRawbt.test.ts` untuk tiket `STAFF` (pastikan `entrySource` default `'STAFF'` mempertahankan seluruh label & byte header/hero/detail/cut yang diuji sebelumnya, dengan tambahan QR `GS ( k` di bawah nomor karcis).
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `escposBuilder.ts` menyisipkan perintah ESC/POS QR Code `GS ( k` untuk 6 digit di bawah Hero Block dan memformat tiket `STAFF`, `DISPENSER` Opsi A, serta `DISPENSER` Opsi B dengan benar.
  </done>
</task>

<task type="auto">
  <name>Perbarui Browser Print HTML di printer.ts dan tambahkan unit test di tests/escposRawbt.test.ts</name>
  <files>
    src/lib/printer.ts
    tests/escposRawbt.test.ts
  </files>
  <action>
    1. Perbarui `buildBrowserPrintReceiptHtml` di `src/lib/printer.ts`:
       - Import `buildQrCodeSvgString` dari `../utils/qrCodeSvg`.
       - Render QR Code 6 digit tajam (hitam-putih pekat, rata tengah, ukuran `104px` untuk `58mm` dan `124px` untuk `80mm`) tepat di bawah `<div class="ticket-number">` di dalam `.hero`.
       - Terapkan logika sumber identik dengan `escposBuilder.ts`:
         - `STAFF`: tampilkan baris `Plat Nomor`, `Kendaraan`, `Jam Masuk`, dan `TARIF` seperti biasa.
         - `DISPENSER` Opsi A (`entrySource === 'DISPENSER'` & `isGeneralDispenser || !vehicleName`): sembunyikan baris `Plat Nomor` kosong, tampilkan baris `<span>Jenis</span><span class="bold">Ditentukan di Keluar</span>`, dan pada blok tarif tampilkan `<div class="dispenser-rate-note bold center">Tarif sesuai kendaraan di pintu keluar</div>`.
         - `DISPENSER` Opsi B (`entrySource === 'DISPENSER'` & `vehicleName` terisi): sembunyikan baris `Plat Nomor` kosong, tampilkan `Kendaraan` dan `TARIF` flat sesuai jalur.
         - Footer khusus Dispenser: tampilkan blok peringatan tebal `<div class="dispenser-warning bold">SIMPAN KARCIS INI • KARCIS HILANG WAJIB TUNJUKKAN STNK</div>`, plus `<div class="dispenser-fine bold">Denda karcis hilang: Rp ...</div>` jika `lostTicketFine > 0`.

    2. Perluas `tests/escposRawbt.test.ts` dengan unit test baru (tetap mempertahankan semua test Phase 6 & Phase 11):
       - Verifikasi sequence byte native ESC/POS QR Code (`0x1D, 0x28, 0x6B`) Model 2 (`0x32`), module size `5` (`58mm`) & `6` (`80mm`), Error Correction `M` (`0x31`), serta string 6 digit `ticketNumber` di dalam payload ESC/POS.
       - Verifikasi karcis `DISPENSER` Opsi A (`entrySource: 'DISPENSER'`, `plateNumber: null`, `vehicleName: null`, `isGeneralDispenser: true`, `lostTicketFine: 10000`):
         - Tidak mengandung teks `Plat Nomor`
         - Mengandung `Ditentukan di Keluar` dan `Tarif sesuai kendaraan di pintu keluar`
         - Mengandung `SIMPAN KARCIS INI` & `KARCIS HILANG WAJIB TUNJUKKAN STNK` & `Rp 10.000`
       - Verifikasi karcis `DISPENSER` Opsi B (`entrySource: 'DISPENSER'`, `plateNumber: null`, `vehicleName: 'Motor'`, `amount: 2000`, `lostTicketFine: 0`):
         - Tidak mengandung `Plat Nomor`
         - Mengandung `Motor` dan `Rp 2.000`
         - Mengandung peringatan STNK namun TIDAK mengandung teks `DENDA KARCIS HILANG`
       - Verifikasi `buildBrowserPrintReceiptHtml` menyertakan `<svg` QR Code offline (tanpa `http://` atau `https://`) dan format Opsi A/B yang sesuai.

    AVOID: Menggunakan regex rapuh yang bergantung pada spasi antar-kolom pada `58mm` vs `80mm`; uji keberadaan substring penting dan byte sequence `0x1D, 0x28, 0x6B` secara eksak.
  </action>
  <verify>
    npm run test:printer
    npm run typecheck
  </verify>
  <done>
    Seluruh unit test di `npm run test:printer` (termasuk test baru QR Code `0x1D, 0x28, 0x6B`, Opsi A, Opsi B, dan Browser Print SVG) lulus 100% dan `npm run typecheck` exit code 0.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run test:printer` seluruh test PASS
- [ ] `npm run typecheck` exit code 0
- [ ] Output ESC/POS mengandung byte `0x1D, 0x28, 0x6B` (Model 2, module size 5/6, EC M) untuk 6 digit `ticketNumber`
- [ ] Output Browser Print HTML mengandung inline `<svg>` QR Code tanpa URL internet eksternal
</verification>

<success_criteria>
- [ ] All 3 tasks verified
- [ ] All must-haves confirmed
</success_criteria>
