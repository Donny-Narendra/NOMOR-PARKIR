---
phase: 9
plan: 4
wave: 3
depends_on:
  - "9.2"
files_modified:
  - src/utils/devicePrefix.ts
  - src/pages/PosWorkspacePage.tsx
  - src/components/settings/PrinterConfigTab.tsx
  - tests/devicePrefix.test.ts
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "src/utils/devicePrefix.ts menyediakan getOrCreateDevicePrefix() dari localStorage ('nomor_parkir_device_prefix') dengan 2 digit acak 1-9 (11-99 tanpa angka 0, 81 kombinasi unik) dan validasi regex /^[1-9][1-9]$/"
    - "Nomor karcis online maupun offline (Dexie.js) wajib berformat 6 digit angka murni (${devicePrefix}${String(dailySequence).padStart(4, '0')}, misal 110001..990001) tanpa huruf 'PK' dan tanpa tanda '-'"
    - "Nomor urut harian (dailySequence) di perangkat otomatis di-reset ke 0001 saat berganti tanggal"
    - "Tab Konfigurasi Printer / Perangkat (PrinterConfigTab.tsx) menampilkan kolom 'Kode Prefix Perangkat (2 Angka: 11–99)' dengan validasi /^[1-9][1-9]$/ dan preview struk 6 digit angka murni"
    - "Pencarian cepat Pos Keluar (F2) dan format struk cetak (WebUSB, Browser Print, RawBT) menampilkan nomor karcis 6 digit angka murni dengan rapi"
  artifacts:
    - "src/utils/devicePrefix.ts"
    - "src/pages/PosWorkspacePage.tsx"
    - "src/components/settings/PrinterConfigTab.tsx"
    - "tests/devicePrefix.test.ts"
---

# Plan 9.4: Helper Device Prefix 2 Angka Murni, Generator Karcis 6 Digit, Pengaturan & Printer Thermal

## Objective
Mengimplementasikan identitas prefix perangkat 2 digit angka murni (`11`–`99`, tanpa angka `0`), mengintegrasikan generator nomor karcis 6 digit angka murni (online & offline dengan reset harian `0001`), menambahkan pengaturan prefix perangkat di `PrinterConfigTab.tsx`, serta memastikan pencarian cepat Pos Keluar (`F2`) dan cetak thermal (WebUSB, Browser Print, RawBT) berjalan mulus di semua ukuran layar.

Purpose: Menghilangkan risiko bentrok nomor karcis ketika beberapa perangkat pos beroperasi bersamaan atau dalam kondisi offline, sekaligus memudahkan input pencarian cepat 6 digit angka di Pos Keluar.
Output: `src/utils/devicePrefix.ts`, `tests/devicePrefix.test.ts`, pembaruan `src/pages/PosWorkspacePage.tsx`, dan pembaruan `src/components/settings/PrinterConfigTab.tsx`.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `src/pages/PosWorkspacePage.tsx`
- `src/components/settings/PrinterConfigTab.tsx`
- `src/lib/printer.ts`
- `src/utils/escposBuilder.ts`
- `tests/escposRawbt.test.ts`

## Tasks

<task type="auto">
  <name>Create src/utils/devicePrefix.ts Helper and Unit Tests</name>
  <files>
    src/utils/devicePrefix.ts
    tests/devicePrefix.test.ts
  </files>
  <action>
    1. Buat `src/utils/devicePrefix.ts` dengan TypeScript ketat (tanpa `any`):
       - Konstanta:
         - `export const DEVICE_PREFIX_STORAGE_KEY = 'nomor_parkir_device_prefix';`
         - `export const DAILY_SEQ_STORAGE_KEY = 'nomor_parkir_daily_ticket_seq';`
         - `export const DEVICE_PREFIX_REGEX = /^[1-9][1-9]$/;`
         - `export const TICKET_NUMBER_6DIGIT_REGEX = /^[1-9][1-9][0-9]{4}$/;`
       - Fungsi:
         - `isValidDevicePrefix(value: string): boolean` -> `DEVICE_PREFIX_REGEX.test(value.trim())`.
         - `generateRandomDevicePrefix(): string` -> membangkitkan 2 digit masing-masing bernilai `1`–`9` (`Math.floor(Math.random() * 9) + 1`, total 81 kombinasi tanpa angka `0`).
         - `getOrCreateDevicePrefix(): string` -> membaca `localStorage.getItem(DEVICE_PREFIX_STORAGE_KEY)`; jika valid, kembalikan; jika belum ada atau rusak, generate via `generateRandomDevicePrefix()`, simpan permanen ke `localStorage`, lalu kembalikan.
         - `setDevicePrefix(value: string): string` -> trim, validasi `isValidDevicePrefix`, lempar `Error('Kode prefix perangkat harus 2 angka (11–99, tanpa angka 0).')` jika tidak valid, simpan ke `localStorage`, lalu kembalikan.
         - `formatLocalDateKey(date: Date = new Date()): string` -> menghasilkan `YYYY-MM-DD` berdasarkan waktu lokal perangkat.
         - `getNextDailyTicketNumber(now: Date = new Date()): string` -> membaca state `{ date: string; seq: number }` dari `localStorage` (`DAILY_SEQ_STORAGE_KEY`); jika `date !== formatLocalDateKey(now)` reset `seq` ke `0`; increment `nextSeq = Math.min(9999, seq + 1)`; simpan `{ date, seq: nextSeq }`; kembalikan `${getOrCreateDevicePrefix()}${String(nextSeq).padStart(4, '0')}`.
         - `syncLocalDailySequence(ticketNumber: string, now: Date = new Date()): void` -> jika `ticketNumber` valid 6 digit dan prefix-nya sama dengan `getOrCreateDevicePrefix()`, ambil 4 digit terakhir sebagai `serverSeq` dan simpan `Math.max(currentSeq, serverSeq)` untuk hari ini agar transisi online -> offline tidak mengulang nomor yang sudah terpakai.
    2. Buat `tests/devicePrefix.test.ts` menguji:
       - `isValidDevicePrefix` menerima `11`, `19`, `21`, `99` dan menolak `00`, `01`, `10`, `20`, `90`, `100`, `PK`, `1a`.
       - `generateRandomDevicePrefix` dalam 500 iterasi selalu cocok `/^[1-9][1-9]$/` dan tidak pernah mengandung `'0'`.
       - `getOrCreateDevicePrefix` persisten di `localStorage` dan `setDevicePrefix` memperbarui nilai secara valid.
       - `getNextDailyTicketNumber` menghasilkan 6 digit angka murni (`110001`, `110002`), dan otomatis reset ke `0001` saat tanggal berubah.

    AVOID: Menggunakan `Math.floor(11 + Math.random() * 89)` karena akan menghasilkan angka berakhiran `0` (`20`, `30`, ..., `90`) yang melanggar aturan "tiap digit 1–9, tanpa angka 0 -> 81 kombinasi unik".
  </action>
  <verify>npm run typecheck</verify>
  <done>`src/utils/devicePrefix.ts` dan `tests/devicePrefix.test.ts` selesai dengan TypeScript ketat; generator hanya menghasilkan 81 kombinasi `[1-9][1-9]` dan reset urutan harian ke `0001` saat ganti tanggal.</done>
</task>

<task type="auto">
  <name>Integrate 6-Digit Numeric Ticket Generation & F2 Search in PosWorkspacePage</name>
  <files>
    src/pages/PosWorkspacePage.tsx
  </files>
  <action>
    Perbarui `src/pages/PosWorkspacePage.tsx`:
    1. Import `getNextDailyTicketNumber`, `getOrCreateDevicePrefix`, `syncLocalDailySequence` dari `../utils/devicePrefix`.
    2. Di `saveOfflineEntry()`:
       - Ganti `PK-OFF-${ticketSuffix}` menjadi `const ticketNumber = getNextDailyTicketNumber(new Date());` (format 6 digit angka murni, misal `110001`).
    3. Di submit online `api.parking.entry(...)`:
       - Kirim `device_prefix: getOrCreateDevicePrefix()` dalam payload:
         ```ts
         const { transaction } = await api.parking.entry({
           plate_number: cleanPlate,
           vehicle_type_id: selectedVehicle.id,
           device_prefix: getOrCreateDevicePrefix(),
         });
         syncLocalDailySequence(transaction.ticket_number);
         ```
    4. Pastikan input pencarian cepat Pos Keluar (`F2`) mendukung pencarian 6 digit angka karcis maupun plat nomor dengan mulus, dan perbarui placeholder contoh karcis dari `PK-xxxx` (jika ada) ke contoh 6 digit angka (misal `Cari No. Karcis (110001) atau Plat Nomor... [F2]`).
    5. Pastikan payload cetak `dispatchTicketPrint` (untuk ENTRY dan EXIT pada mode WebUSB, Browser Print, Bluetooth, dan RawBT) meneruskan `ticketNumber` 6 digit murni tanpa modifikasi.

    AVOID: Menyisipkan prefix `'PK-'` atau `'#'` ke dalam nilai `ticket_number` yang disimpan di D1/Dexie atau dicetak di struk thermal.
  </action>
  <verify>npm run typecheck</verify>
  <done>Entry online maupun offline di `PosWorkspacePage.tsx` menghasilkan nomor karcis 6 digit angka murni, sinkron dengan counter harian lokal, serta pencarian F2 dan cetak struk menampilkan 6 digit dengan rapi.</done>
</task>

<task type="auto">
  <name>Add Device Prefix Setting Input in PrinterConfigTab & Run Full Verification Build</name>
  <files>
    src/components/settings/PrinterConfigTab.tsx
  </files>
  <action>
    1. Perbarui `src/components/settings/PrinterConfigTab.tsx`:
       - Import `getOrCreateDevicePrefix`, `isValidDevicePrefix`, `setDevicePrefix` dari `../../utils/devicePrefix`.
       - Tambahkan state `devicePrefixInput` (diinisialisasi dari `getOrCreateDevicePrefix()`) dan `prefixError: string | null`.
       - Tambahkan blok input **"Kode Prefix Perangkat (2 Angka: 11–99)"** di dalam form konfigurasi (responsif Desktop/Tablet/Mobile Android, `min-h-[44px]`, `inputMode="numeric"`, `maxLength={2}`, `font-mono-tabular`):
         - Validasi real-time & saat submit dengan `isValidDevicePrefix` (`^[1-9][1-9]$`).
         - Jika tidak valid, tampilkan pesan error inline merah: `'Kode prefix harus 2 digit angka 1–9 tanpa angka 0 (contoh: 11 untuk Pos 1, 12 untuk Pos 2).'`, dan cegah penyimpanan sebelum valid.
         - Tampilkan helper text singkat: `'Menentukan 2 digit awal nomor karcis 6 digit di perangkat ini (Pos 1 = 11, Pos 2 = 12, tanpa angka 0).'`.
       - Saat `handleSave` atau `handleTestPrint`: simpan `setDevicePrefix(devicePrefixInput)` bersamaan dengan `savePrinterConfig(config)`.
       - Perbarui `SAMPLE_TICKET` menjadi dinamis berdasarkan prefix aktif: `${activePrefix}0001` (misal `110001`, bukan lagi `PK-0842`), sehingga Preview Struk Thermal dan Tes Cetak Karcis (WebUSB, Browser Print, RawBT) langsung menampilkan format 6 digit angka murni.
    2. Jalankan verifikasi kompilasi dan build penuh proyek:
       - `npm run typecheck`
       - `npm run typecheck:functions`
       - `npm run test:printer`
       - `npm run build`

    AVOID: Menggunakan tipe `any` atau merusak layout responsif 12-kolom (`grid-cols-1 lg:grid-cols-12`) pada `PrinterConfigTab.tsx`.
  </action>
  <verify>npm run typecheck; npm run typecheck:functions; npm run test:printer; npm run build</verify>
  <done>Kolom "Kode Prefix Perangkat (2 Angka: 11–99)" aktif dengan validasi `/^[1-9][1-9]$/`, preview & tes cetak menampilkan 6 digit angka murni (`${prefix}0001`), serta `typecheck`, `typecheck:functions`, `test:printer`, dan `build` lulus seluruhnya.</done>
</task>

## Verification
After all tasks, verify:
- [ ] `npm run typecheck`, `npm run typecheck:functions`, `npm run test:printer`, dan `npm run build` seluruhnya lulus dengan exit code 0 dan 0 tipe `any`.
- [ ] `src/utils/devicePrefix.ts` hanya menghasilkan kombinasi `[1-9][1-9]` (81 kombinasi tanpa `0`) dan mereset nomor urut harian ke `0001` saat berganti tanggal.
- [ ] Nomor karcis online & offline berformat 6 digit angka murni (misal `110001`) di UI Pos Parkir, pencarian `F2`, Preview Struk Thermal, dan output cetak WebUSB / Browser Print / RawBT.

## Success Criteria
- [ ] All tasks verified
- [ ] Must-haves confirmed
