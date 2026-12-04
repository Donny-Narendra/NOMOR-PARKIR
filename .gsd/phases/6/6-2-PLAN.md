---
phase: 6
plan: 2
wave: 2
depends_on: ["6-1"]
files_modified:
  - src/lib/printer.ts
  - src/components/settings/PrinterConfigTab.tsx
  - src/pages/PosWorkspacePage.tsx
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "PrinterConfigTab renders radio option 'Bluetooth Android (RawBT 1-Klik)' with required helper text and persists mode RAWBT across page refresh in localStorage"
    - "Clicking 'Tes Cetak Karcis' when mode is RAWBT invokes printViaRawBT directly without opening Browser Print dialog"
    - "Clicking 'Cetak Karcis Masuk' (and exit receipt print) in PosWorkspacePage when mode is RAWBT invokes printViaRawBT directly without opening Browser Print dialog"
    - "Existing PC print modes (webusb, bluetooth, browser_kiosk), D1 API (/functions/api/), and Dexie.js offlineDb remain completely unchanged in behavior"
  artifacts:
    - "src/lib/printer.ts"
    - "src/components/settings/PrinterConfigTab.tsx"
    - "src/pages/PosWorkspacePage.tsx"
---

# Plan 6.2: Integrasi Pengaturan RawBT & Cetak 1-Klik di Pos Parkir

## Objective
Menghubungkan adapter RawBT ke router printer (`src/lib/printer.ts`), menambahkan opsi radio **"Bluetooth Android (RawBT 1-Klik)"** beserta persistensi & Tes Cetak di `PrinterConfigTab.tsx`, serta memastikan cetak karcis masuk dan struk keluar di `PosWorkspacePage.tsx` langsung memanggil `printViaRawBT(...)` saat mode `RAWBT` aktif tanpa membuka dialog Browser Print.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `src/utils/escposBuilder.ts`
- `src/utils/rawbtPrinter.ts`
- `src/lib/printer.ts`
- `src/components/settings/PrinterConfigTab.tsx`
- `src/pages/PosWorkspacePage.tsx`

## Tasks

<task type="auto">
  <name>Route RAWBT Mode in src/lib/printer.ts Without Altering Existing PC Modes</name>
  <files>
    src/lib/printer.ts
  </files>
  <action>
    Perbarui router printer di `src/lib/printer.ts` agar mendukung persistensi dan eksekusi mode `'RAWBT'` secara mulus tanpa mengubah perilaku mode PC yang sudah berjalan (`webusb`, `bluetooth`, `browser_kiosk`).

    Steps:
    1. Pada `loadPrinterConfig()`:
       - Deteksi `parsed.mode === 'RAWBT' || parsed.mode === 'rawbt'` dan resolve menjadi `'RAWBT'`.
       - Pertahankan fallback default `'webusb'` serta resolusi `'bluetooth'` dan `'browser_kiosk'` seperti semula.
    2. Pada `connectPrinterDevice(mode)`:
       - Tangani `mode === 'RAWBT'` dengan mengembalikan `{ ok: true, label: 'RawBT Android Bridge', message: 'Mode RawBT tidak memerlukan pairing browser — pastikan aplikasi RawBT terpasang dan printer Bluetooth sudah dipasangkan di HP Android.' }`.
    3. Pada `printParkingTicket(ticket, config)`:
       - Terima `EscPosTicketPayload` (kompatibel penuh dengan `PrintableTicketData`).
       - Jika `config.mode === 'RAWBT'`, langsung kembalikan `printViaRawBT(ticket, config)` tanpa pernah membuka `printViaBrowserKiosk`, WebUSB, maupun Web Bluetooth.
    4. Pertahankan fungsi `printViaWebUsb`, `printViaBluetooth`, dan `printViaBrowserKiosk` 100% utuh.

    AVOID: Mengubah logika `printViaWebUsb`, `printViaBluetooth`, `printViaBrowserKiosk`, key `localStorage` (`nomor_parkir_printer_config`), maupun file `Dexie.js`/API D1.
    USE: Early return eksplisit untuk `config.mode === 'RAWBT'`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `loadPrinterConfig()` menyimpan dan memulihkan mode `RAWBT`, serta `printParkingTicket()` langsung memanggil `printViaRawBT` ketika mode `RAWBT` aktif.
  </done>
</task>

<task type="auto">
  <name>Add "Bluetooth Android (RawBT 1-Klik)" Radio Option & Test Print in PrinterConfigTab.tsx</name>
  <files>
    src/components/settings/PrinterConfigTab.tsx
  </files>
  <action>
    Tambahkan opsi radio ke-3/ke-4 untuk mode `RAWBT` pada Tab Pengaturan Printer Thermal dan hubungkan tombol "Tes Cetak Karcis" ke RawBT saat mode tersebut dipilih.

    Steps:
    1. Tambahkan kartu radio option **"Bluetooth Android (RawBT 1-Klik)"** (`checked={config.mode === 'RAWBT'}`, `onChange={() => setMode('RAWBT')}`) dengan ikon `Smartphone` dari `lucide-react` dan teks keterangan persis: *"Wajib install aplikasi RawBT di HP Android & pasangkan printer Bluetooth"*.
    2. Pertahankan seluruh opsi radio yang sudah ada (`webusb`, `bluetooth`, `browser_kiosk`) agar mode cetak PC tidak terganggu.
    3. Saat `config.mode === 'RAWBT'`:
       - Sembunyikan panel pairing "Hubungkan Printer" WebUSB/BLE (`isDirectMode` tetap `config.mode === 'webusb' || config.mode === 'bluetooth'`).
       - Tampilkan kotak info ringkas mengenai cetak offline 1-klik lewat RawBT (serta peringatan lembut berwarna amber jika `!isAndroidDevice()` ketika dibuka di PC/iOS).
    4. Pastikan `handleSave` menyimpan `config` (`mode: 'RAWBT'`, `paperWidth`, `venueName`, `footerMessage`) ke `localStorage` via `savePrinterConfig(config)`.
    5. Pastikan `handleTestPrint` ("Tes Cetak Karcis") menyimpan konfigurasi lalu memanggil `printViaRawBT(SAMPLE_TICKET, config)` saat `config.mode === 'RAWBT'` (atau `printParkingTicket(SAMPLE_TICKET, config)`) dan menampilkan feedback status secara jelas.

    AVOID: Merombak tema visual Stitch, preview struk thermal, atau tab pengaturan lain (`VehicleRatesTab`, `UsersTab`).
    USE: Pola state dan styling kartu radio yang konsisten dengan opsi printer existing di `PrinterConfigTab.tsx`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    Opsi **Bluetooth Android (RawBT 1-Klik)** tampil di `PrinterConfigTab.tsx`, tersimpan persisten di `localStorage` setelah refresh, dan "Tes Cetak Karcis" mengirim payload ke `printViaRawBT` saat mode `RAWBT` dipilih.
  </done>
</task>

<task type="auto">
  <name>Integrate 1-Click RawBT Print in PosWorkspacePage.tsx (Entry & Exit Receipt)</name>
  <files>
    src/pages/PosWorkspacePage.tsx
  </files>
  <action>
    Integrasikan pemanggilan langsung `printViaRawBT(...)` pada Workspace Pos Parkir untuk cetak karcis masuk dan struk keluar ketika mode printer aktif adalah `RAWBT`, tanpa membuka dialog Browser Print dan tanpa mengubah alur D1 API atau Dexie.js offline queue.

    Steps:
    1. Pada `handleEntrySubmit` (baik jalur `saveOfflineEntry` maupun jalur online):
       - Muat konfigurasi printer aktif (`const printerConfig = loadPrinterConfig()`).
       - Jika `printerConfig.mode === 'RAWBT'`, panggil `printViaRawBT(ticketData, printerConfig)` secara langsung (tanpa membuka dialog Browser Print); jika mode lain, tetap panggil `printParkingTicket(ticketData, printerConfig)`.
       - Tampilkan feedback yang jujur: transaksi masuk tetap tersimpan, dan pesan feedback menyertakan hasil cetak (`printRes.message`, dengan penekanan peringatan bila `printRes.ok === false` misalnya dicoba dari PC/iOS).
    2. Tambahkan dukungan cetak struk keluar 1-klik di `PosWorkspacePage.tsx`:
       - Simpan detail transaksi keluar yang baru selesai ke state lokal `lastCompletedExit` (memuat `ticketNumber`, `plateNumber`, `vehicleName`, `entryTimeFormatted`, `exitTimeFormatted`, `amount`, `paymentMethod`, `isVip`, `vipReason`, `receiptType: 'EXIT'`).
       - Tampilkan tombol **"Cetak Struk Keluar"** di banner status sukses pembayaran keluar; ketika diklik saat `loadPrinterConfig().mode === 'RAWBT'`, panggil `printViaRawBT(lastCompletedExit, printerConfig)` langsung tanpa dialog Browser Print (untuk mode PC lain, panggil `printParkingTicket(...)`).
    3. Pertahankan 100% seluruh shortcut keyboard (`1-4`, `Enter`, `F2`), panggilan `/functions/api/` (`api.parking.entry`, `api.parking.exit`), serta logika `offlineDb.sync_queue` & `offlineDb.local_parked`.

    AVOID: Mengubah `src/db/offlineDb.ts`, `src/hooks/useOfflineSync.ts`, atau `/functions/api/`, dan jangan memicu `window.print()` otomatis saat exit untuk pengguna PC.
    USE: `printViaRawBT` langsung untuk mode `RAWBT` dan `printParkingTicket` untuk mode PC existing.
  </action>
  <verify>
    npm run typecheck; if ($LASTEXITCODE -eq 0) { npm run typecheck:functions }; if ($LASTEXITCODE -eq 0) { npm run test:printer }; if ($LASTEXITCODE -eq 0) { npm run build }
  </verify>
  <done>
    Cetak karcis masuk & struk keluar di `PosWorkspacePage.tsx` memanggil `printViaRawBT(...)` langsung saat mode `RAWBT` aktif tanpa dialog Browser Print, dan `typecheck`, `typecheck:functions`, `test:printer`, serta `build` seluruhnya lulus dengan exit code 0.
  </done>
</task>

## Must-Haves
- [ ] Opsi radio **Bluetooth Android (RawBT 1-Klik)** muncul di Tab Pengaturan Printer Thermal dengan keterangan wajib dan persistensi `RAWBT` di `localStorage` setelah refresh.
- [ ] Tombol **Tes Cetak Karcis**, **Cetak Karcis Masuk**, dan **Cetak Struk Keluar** langsung memanggil `printViaRawBT(...)` ketika mode `RAWBT` aktif tanpa membuka dialog Browser Print.
- [ ] Logika Cloudflare D1 API (`/functions/api/`), `Dexie.js`, dan mode cetak PC (`webusb`, `bluetooth`, `browser_kiosk`) tidak berubah.
- [ ] `npm run typecheck`, `npm run typecheck:functions`, `npm run test:printer`, dan `npm run build` lulus tanpa error dan tanpa `any`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Ready for `/verify 6`
