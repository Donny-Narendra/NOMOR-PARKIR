---
phase: 6
plan: 1
wave: 1
depends_on: []
files_modified:
  - src/types/domain.ts
  - src/utils/escposBuilder.ts
  - src/lib/thermalEscPos.ts
  - src/utils/rawbtPrinter.ts
  - tests/escposRawbt.test.ts
  - package.json
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "escposBuilder produces valid ESC/POS Uint8Array payloads for both 58mm (32 chars/line) and 80mm (48 chars/line)"
    - "ESC/POS payload includes Init (0x1B 0x40), Center Header, Bold+Double-Height ticket & plate, Left details (vehicle, entry time, flat rate / VIP status), Center Footer, 3-4 line feeds, and Partial Cut (0x1D 0x56 0x41 0x03)"
    - "uint8ArrayToBase64 encodes small and large Uint8Array buffers without RangeError and builds rawbt:base64,<payload> URI"
    - "Non-Android devices (PC/iOS) receive an informative warning instead of silently failing or triggering invalid URI navigation"
  artifacts:
    - "src/utils/escposBuilder.ts"
    - "src/utils/rawbtPrinter.ts"
    - "tests/escposRawbt.test.ts"
---

# Plan 6.1: Pure ESC/POS Builder (58mm/80mm), RawBT Base64 Adapter & Unit Tests

## Objective
Membangun fondasi murni pencetakan ESC/POS (`src/utils/escposBuilder.ts`) untuk lebar kertas `58mm` (32 karakter/baris) dan `80mm` (48 karakter/baris), adapter jembatan RawBT Android (`src/utils/rawbtPrinter.ts`) dengan konversi `Uint8Array` ke Base64 anti-`RangeError`, serta unit test otomatis (`tests/escposRawbt.test.ts`), tanpa menyentuh API Cloudflare D1, `Dexie.js`, maupun mode cetak PC (`webusb`, `bluetooth`, `browser_kiosk`).

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `src/lib/thermalEscPos.ts`
- `package.json`

## Tasks

<task type="auto">
  <name>Extend PrinterPrintMode & Build Pure ESC/POS Byte Builder (src/utils/escposBuilder.ts)</name>
  <files>
    src/types/domain.ts
    src/utils/escposBuilder.ts
    src/lib/thermalEscPos.ts
  </files>
  <action>
    Perluas tipe mode printer di `src/types/domain.ts` dan buat modul builder ESC/POS murni di `src/utils/escposBuilder.ts`, lalu arahkan `src/lib/thermalEscPos.ts` untuk mendelegasikan pembentuk byte ke builder baru.

    Steps:
    1. Pada `src/types/domain.ts`:
       - Perluas `PrinterPrintMode` menjadi `'webusb' | 'bluetooth' | 'browser_kiosk' | 'RAWBT'` dengan tetap mempertahankan seluruh mode cetak PC yang sudah ada.
    2. Buat `src/utils/escposBuilder.ts` dalam TypeScript ketat (nol `any`, kompatibel dengan `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`):
       - Export interface `EscPosTicketPayload` yang kompatibel dengan `PrintableTicketData`: `ticketNumber: string`, `plateNumber: string`, `vehicleName: string`, `entryTimeFormatted: string`, `amount: number`, serta field opsional `exitTimeFormatted?: string | null`, `paymentMethod?: PaymentMethod | null`, `isVip?: boolean`, `vipReason?: string | null`, `receiptType?: 'ENTRY' | 'EXIT'`.
       - Export interface `EscPosBuilderOptions` (`paperWidth: PrinterPaperWidth`, `venueName: string`, `footerMessage: string`).
       - Export helper `getPaperCharWidth(paperWidth: PrinterPaperWidth): 32 | 48`, `formatRupiahPlain(amount: number): string`, dan fungsi murni `buildEscPosTicket(ticket: EscPosTicketPayload, options: EscPosBuilderOptions): Uint8Array`.
       - Susun urutan byte ESC/POS standar:
         * Init printer: `[0x1B, 0x40]`
         * Center align (`[0x1B, 0x61, 0x01]`) + Bold ON (`[0x1B, 0x45, 0x01]`) untuk Nama Tempat Wisata yang di-wrap sesuai lebar kertas (`.toUpperCase()`), Bold OFF (`[0x1B, 0x45, 0x00]`), subjudul (`KARCIS PARKIR RESMI` untuk entry atau `STRUK KELUAR PARKIR` untuk exit), lalu garis pemisah `'-'.repeat(width)`.
         * Bold + Double Height (`[0x1B, 0x45, 0x01]` + `[0x1D, 0x21, 0x01]`) tetap center align untuk **Nomor Karcis** dan **Plat Nomor** (uppercase), lalu reset ukuran (`[0x1D, 0x21, 0x00]`) dan reset bold (`[0x1B, 0x45, 0x00]`), diikuti garis pemisah.
         * Left align (`[0x1B, 0x61, 0x00]`) untuk detail menggunakan `formatKeyValueLine(label, value, width)` (aman memotong/membungkus agar tidak melewati 32 atau 48 kolom): `Kendaraan`, `Jam Masuk`, opsional `Jam Keluar`, opsional `Metode` (`Tunai` / `QRIS Statis` / `Gratis / VIP`), serta `TARIF FLAT` (`Rp ...`) ATAU `STATUS` = `VIP (GRATIS)` + `Alasan VIP` jika `ticket.isVip || ticket.paymentMethod === 'VIP'`.
         * Garis pemisah, lalu Center align (`[0x1B, 0x61, 0x01]`) untuk pesan footer yang di-wrap rapi sesuai lebar kertas.
         * Line feed 4 baris (`[0x1B, 0x64, 0x04]`) + Partial Cut (`[0x1D, 0x56, 0x41, 0x03]`).
         * Sanitasi karakter non-ASCII (mis. em-dash, curly quotes) ke ASCII polos agar printer thermal tidak mencetak karakter acak.
    3. Refaktor `src/lib/thermalEscPos.ts`:
       - Re-export `formatRupiahPlain` dan definisikan `PrintableTicketData` kompatibel dengan `EscPosTicketPayload`.
       - Delegasikan `buildEscPosTicketBytes(ticket, config)` ke `buildEscPosTicket(ticket, { paperWidth: config.paperWidth, venueName: config.venueName, footerMessage: config.footerMessage })`.

    AVOID: Menggunakan tipe `any`, menghapus nilai `PrinterPrintMode` yang sudah ada (`webusb`, `bluetooth`, `browser_kiosk`), atau menyentuh `/functions/api/` maupun `src/db/offlineDb.ts`.
    USE: `TextEncoder` standar Web API dan konstanta hex ESC/POS eksplisit dalam `Uint8Array`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `src/utils/escposBuilder.ts` terkompilasi tanpa error di TypeScript strict, menghasilkan byte ESC/POS valid untuk `58mm` (32 karakter) dan `80mm` (48 karakter), dan `src/lib/thermalEscPos.ts` mendelegasikan tanpa merusak pemanggil lama.
  </done>
</task>

<task type="auto">
  <name>Build RawBT Android Printer Adapter (src/utils/rawbtPrinter.ts)</name>
  <files>
    src/utils/rawbtPrinter.ts
  </files>
  <action>
    Buat modul adapter cetak RawBT untuk HP Android yang mengonversi `Uint8Array` ESC/POS ke Base64 secara aman dan memicu URI `rawbt:base64,...`.

    Steps:
    1. Implementasikan `uint8ArrayToBase64(bytes: Uint8Array): string` menggunakan chunking aman (`const CHUNK_SIZE = 0x8000`) dengan loop indeks biasa membangun string biner lalu `btoa(binary)` agar bebas dari `RangeError: Maximum call stack size exceeded` pada buffer besar.
    2. Implementasikan `buildRawBtUri(bytes: Uint8Array): string` yang mengembalikan `` `rawbt:base64,${uint8ArrayToBase64(bytes)}` ``.
    3. Implementasikan `isAndroidDevice(userAgent?: string): boolean` yang membaca `userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')` dan memeriksa `/Android/i.test(ua)`.
    4. Export interface `RawBtPrintResult`: `{ ok: boolean; isAndroid: boolean; message: string; byteLength?: number; uri?: string }`.
    5. Implementasikan `triggerRawBtUri(uri: string): void` yang membuat elemen `<a href={uri} rel="noopener noreferrer">` tersembunyi (`display: none`), menempelkan sementara ke `document.body`, memanggil `.click()`, lalu langsung menghapusnya (dengan fallback `window.location.href = uri` bila anchor click gagal).
    6. Export `printViaRawBT(ticket: EscPosTicketPayload, config: ThermalPrinterConfig): RawBtPrintResult`:
       - Bangun `bytes` melalui `buildEscPosTicket(ticket, { paperWidth: config.paperWidth, venueName: config.venueName, footerMessage: config.footerMessage })`.
       - Bangun `uri = buildRawBtUri(bytes)`.
       - Jika `!isAndroidDevice()`, JANGAN picu navigasi URI; kembalikan `{ ok: false, isAndroid: false, byteLength: bytes.length, message: 'Mode Bluetooth Android (RawBT) hanya berjalan di perangkat Android dengan aplikasi RawBT terpasang. Di PC/iOS, gunakan mode WebUSB atau Browser Print.' }`.
       - Pada perangkat Android, panggil `triggerRawBtUri(uri)` dan kembalikan `{ ok: true, isAndroid: true, byteLength: bytes.length, uri, message: ... }`.

    AVOID: Menggunakan spread `String.fromCharCode(...bytes)`, memanggil `window.print()`, menggunakan tipe `any`, atau menambah dependensi npm baru.
    USE: Chunked character encoding dan DOM anchor trigger yang aman untuk PWA offline di Android Chrome.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `src/utils/rawbtPrinter.ts` terkompilasi tanpa error, mengonversi `Uint8Array` ke Base64 tanpa `RangeError`, mendeteksi Android vs PC/iOS, dan memicu `rawbt:base64,...` hanya pada Android.
  </done>
</task>

<task type="auto">
  <name>Add Automated Unit Tests for ESC/POS Builder & RawBT Adapter</name>
  <files>
    tests/escposRawbt.test.ts
    package.json
  </files>
  <action>
    Buat unit test otomatis memakai `node:test` dan `node:assert/strict` untuk memverifikasi byte ESC/POS `58mm` & `80mm`, encoding Base64 tanpa `RangeError`, dan deteksi perangkat Android.

    Steps:
    1. Buat `tests/escposRawbt.test.ts` yang menguji:
       - Payload `58mm` mengandung Init `[0x1B, 0x40]`, Center `[0x1B, 0x61, 0x01]`, Left `[0x1B, 0x61, 0x00]`, Bold `[0x1B, 0x45, 0x01]`, Double Height `[0x1D, 0x21, 0x01]`, garis pemisah 32 strip (`'-'.repeat(32)`), nomor karcis, plat nomor, nama tempat wisata, pesan footer, line feed `[0x1B, 0x64, 0x04]`, dan diakhiri Partial Cut `[0x1D, 0x56, 0x41, 0x03]`.
       - Payload `80mm` mengandung garis pemisah 48 strip (`'-'.repeat(48)`) dan panjang baris detail sejajar 48 kolom.
       - Payload transaksi VIP / struk keluar menyertakan status `VIP (GRATIS)` dan alasan VIP.
       - `uint8ArrayToBase64` melakukan round-trip sempurna (`Buffer.from(b64, 'base64')`) untuk struk ESC/POS maupun `Uint8Array` sintetis berukuran `100000` byte tanpa `RangeError`.
       - `buildRawBtUri` diawali `rawbt:base64,` dan payload Base64-nya valid.
       - `isAndroidDevice` bernilai `true` untuk User-Agent Android Chrome dan `false` untuk Windows Desktop & iOS Safari.
    2. Tambahkan script `"test:printer"` di `package.json` yang mem-bundle `tests/escposRawbt.test.ts` ke file ESM sementara memakai `esbuild` (sudah tersedia dari `vite`) lalu mengeksekusi `node --test` (bekerja lintas platform di Windows PowerShell & Linux tanpa dependensi baru).

    AVOID: Menginstall framework test baru (`vitest`/`jest`) atau mengubah `dependencies` produksi di `package.json`.
    USE: `node:test`, `node:assert/strict`, dan `esbuild` yang sudah ada.
  </action>
  <verify>
    npm run test:printer; if ($LASTEXITCODE -eq 0) { npm run typecheck }
  </verify>
  <done>
    Seluruh kasus uji di `tests/escposRawbt.test.ts` lulus (exit code 0) dan `npm run typecheck` lulus tanpa error.
  </done>
</task>

## Must-Haves
- [ ] `src/utils/escposBuilder.ts` menghasilkan `Uint8Array` ESC/POS valid untuk `58mm` (32 char) dan `80mm` (48 char) dengan Init, Center Header, Bold+Double-Height No. Karcis & Plat, Left Detail + Tarif/VIP, Center Footer, Feed, dan Partial Cut (`0x1D, 0x56, 0x41, 0x03`).
- [ ] `src/utils/rawbtPrinter.ts` mengonversi `Uint8Array` ke Base64 tanpa `RangeError`, menyusun `rawbt:base64,<payload>`, dan memberi peringatan informatif di non-Android.
- [ ] `npm run test:printer` dan `npm run typecheck` lulus dengan exit code 0 tanpa tipe `any`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Zero changes to `/functions/api/`, `src/db/offlineDb.ts`, or existing PC print behavior
