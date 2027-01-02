---
phase: 17
plan: 4
wave: 3
depends_on:
  - 17-3
files_modified:
  - src/components/settings/PrinterConfigTab.tsx
  - src/components/settings/DispenserConfigTab.tsx
  - src/components/layout/AppShell.tsx
  - src/pages/SettingsPage.tsx
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Tab Konfigurasi Printer Thermal menampilkan opsi ke-5 Local Hardware Bridge (PC Loket — USB/LAN Otomatis) dengan input URL Bridge (default http://127.0.0.1:3001), pilihan Format Kode Pindai (QR / Code 128 / Keduanya), status koneksi live (WebSocket, Arduino COM port, nama printer aktif), dan tombol Tes Koneksi & Cetak Karcis via Bridge"
    - "Tab Mode Dispenser & Perangkat menampilkan opsi ke-3 AUTO_GATE_BRIDGE (Mode Gerbang Otomatis Terpadu — 1 PC Loket — Hardware Bridge) lengkap dengan sinkronisasi URL Bridge + checkbox otomatis pakai printer Bridge, 3 toggle (CH1 otomatis, CH2 otomatis, notifikasi suara & toast), cooldown default 3 detik, dan Panel Diagnostik Cepat (Tes Buka CH1, Tes Buka CH2, Tes Cetak Karcis)"
    - "Top Header Bar (AppShell.tsx) menampilkan badge status real-time Bridge/Hardware saat HARDWARE_BRIDGE atau AUTO_GATE_BRIDGE aktif: Hijau (Bridge Siap • [USB/LAN] • Arduino OK), Kuning (Bridge Terhubung • Arduino Terputus), dan Merah (Hardware Bridge Terputus, klikable ke Pengaturan)"
    - "Seluruh 4 metode printer lama dan Mode 1/2 tetap utuh tanpa regresi serta bebas horizontal overflow pada 390px, 768px, dan 1440px"
  artifacts:
    - "src/components/settings/PrinterConfigTab.tsx mendukung konfigurasi lengkap HARDWARE_BRIDGE & preview QR/Code 128"
    - "src/components/settings/DispenserConfigTab.tsx mendukung Mode 3 AUTO_GATE_BRIDGE & Panel Diagnostik Cepat"
    - "src/components/layout/AppShell.tsx menampilkan badge status real-time Bridge/Hardware"
    - "src/pages/SettingsPage.tsx menghubungkan navigasi cepat ke tab printer dari DispenserConfigTab"
  key_links:
    - "PrinterConfigTab.tsx, DispenserConfigTab.tsx, dan AppShell.tsx berlangganan status live dari src/services/hardwareBridgeClient.ts tanpa polling HTTP"
---

# Plan 17.4: Tab Pengaturan Printer (Bridge & Barcode), Mode Dispenser & Perangkat (Mode 3 + Diagnostik), & Indikator Header Real-Time

<objective>
Mengimplementasikan antarmuka pengaturan dan pemantauan real-time untuk Local Hardware Bridge & Mode Bisnis 3 pada: (1) Tab **Konfigurasi Printer Thermal** (`PrinterConfigTab.tsx`), (2) Tab **Mode Dispenser & Perangkat** (`DispenserConfigTab.tsx` + Panel Diagnostik Cepat CH1/CH2/Tes Cetak), dan (3) indikator status Bridge/Hardware real-time di **Top Header Bar** (`AppShell.tsx`).

Purpose: Memberikan kontrol intuitif kepada pengelola/kasir untuk mengonfigurasi URL Bridge, format QR/Code 128, mengaktifkan Mode 3 (1 PC Loket), menguji relay CH1/CH2 & printer dari satu tempat, serta memantau kesehatan koneksi Bridge & Arduino setiap saat dari header aplikasi.
Output: Pembaruan `src/components/settings/PrinterConfigTab.tsx`, `src/components/settings/DispenserConfigTab.tsx`, `src/components/layout/AppShell.tsx`, dan `src/pages/SettingsPage.tsx`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- src/services/hardwareBridgeClient.ts
- src/lib/printer.ts
- src/utils/dispenserConfig.ts
- src/components/settings/PrinterConfigTab.tsx
- src/components/settings/DispenserConfigTab.tsx
- src/components/layout/AppShell.tsx
- src/pages/SettingsPage.tsx
</context>

<tasks>

<task type="auto">
  <name>Upgrade Tab "Konfigurasi Printer Thermal" (PrinterConfigTab.tsx) untuk metode HARDWARE_BRIDGE & pilihan barcodeMode</name>
  <files>src/components/settings/PrinterConfigTab.tsx</files>
  <action>
    Perbarui `src/components/settings/PrinterConfigTab.tsx`:
    1. Perbarui radio metode ke-5 ke `value="HARDWARE_BRIDGE"`:
       - Judul: **"Local Hardware Bridge (PC Loket — USB/LAN Otomatis)"**
       - Deskripsi: *"Mencetak raw ESC/POS melalui layanan lokal Bridge (http://127.0.0.1:3001) mengikuti printer aktif (USB Thermal / LAN TCP 9100)."*
    2. Saat `config.mode === 'HARDWARE_BRIDGE'` aktif, tampilkan panel konfigurasi ringkas (disimpan ke `localStorage` per perangkat):
       - **Input URL Hardware Bridge** (default `http://127.0.0.1:3001`, disinkronkan dengan `config.bridgeUrl` & `setHardwareBridgeBaseUrl` saat disimpan atau tes cetak; tampilkan badge read-only bila `isDesktopApp()`).
       - **Pilihan Format Kode Pindai di Karcis (`barcodeMode`)** dengan 3 opsi radio/kartu:
         * `'qr'` — *QR Code (Scanner 2D / Kamera HP)*
         * `'code128'` — *Barcode Garis Code 128 (Scanner Laser 1D)*
         * `'both'` — *Keduanya (QR + Barcode 1D)*
       - **Panel Status Koneksi Live Bridge**: berlangganan `subscribeBridgeStatus` dari `src/services/hardwareBridgeClient.ts` (panggil `ensureBridgeConnected()` saat tab ini aktif & mode `HARDWARE_BRIDGE` dipilih), menampilkan 3 indikator jelas:
         * Status WebSocket (`Terhubung` / `Menghubungkan...` / `Terputus`)
         * Status Arduino COM Port (`Terhubung (COM3)` / `Terputus`)
         * Printer Aktif yang dilaporkan Bridge (mode `USB` / `LAN` / `SIMULATOR` + nama/target printer, mis. `58mm Series Printer`)
         * Tombol kecil **"Refresh Status"** yang memanggil `fetchBridgeStatus()` secara manual (1x klik, tanpa polling).
       - **Tombol "Tes Koneksi & Cetak Karcis via Bridge"**: menyimpan URL & `barcodeMode` lalu memanggil `testBridgePrint({ siteName: config.venueName, footerMessage: config.footerMessage, barcodeMode: config.barcodeMode ?? 'qr', ticketNumber: sampleTicket.ticketNumber })` (`POST {bridgeUrl}/api/printer/test`) dan menampilkan feedback sukses/error jelas.
    3. Perbarui Preview Struk Thermal di panel kanan agar merender QR Code, blok garis Barcode Code 128 (SVG batang hitam-putih rapi dengan label 6 digit), atau keduanya mengikuti `config.barcodeMode ?? 'qr'`.
    4. Pastikan 4 metode lama (`webusb`, `bluetooth`, `browser_kiosk`, `RAWBT`) dan seluruh validasi Kode Prefix Perangkat tetap bekerja identik.
    AVOID: Menggunakan `setInterval` untuk mengecek `/api/status` because `subscribeBridgeStatus` sudah menerima pembaruan real-time melalui WebSocket.
  </action>
  <verify>npm run typecheck</verify>
  <done>Tab Konfigurasi Printer Thermal menampilkan opsi ke-5 `HARDWARE_BRIDGE` lengkap dengan input URL, pilihan `barcodeMode`, status live Bridge/Arduino/Printer, tombol Tes Bridge, serta preview struk yang sesuai.</done>
</task>

<task type="auto">
  <name>Upgrade Tab "Mode Dispenser & Perangkat" (DispenserConfigTab.tsx) untuk Mode 3 AUTO_GATE_BRIDGE & Panel Diagnostik Cepat</name>
  <files>src/components/settings/DispenserConfigTab.tsx</files>
  <action>
    Perbarui `src/components/settings/DispenserConfigTab.tsx`:
    1. Tambahkan prop opsional `onOpenPrinterTab?: () => void`.
    2. Tambahkan opsi kartu radio ke-3 pada **Mode Operasional Perangkat Ini** (ubah grid menjadi `grid-cols-1 lg:grid-cols-3` agar rapi di Desktop & menumpuk bersih di Mobile/Tablet):
       - `AUTO_GATE_BRIDGE` — **Mode Gerbang Otomatis Terpadu (1 PC Loket — Hardware Bridge)**
       - Deskripsi: *"Pintu masuk berjalan otomatis di latar belakang saat tombol arcade ditekan (cetak karcis + buka Portal Masuk CH1), sementara layar utama tetap fokus untuk kasir pintu keluar & buka Portal Keluar CH2."*
    3. Saat `config.deviceMode === 'AUTO_GATE_BRIDGE'` dipilih, tampilkan panel pengaturan khusus Mode 3:
       - **Sinkronisasi URL Hardware Bridge**: tampilkan URL aktif (`getHardwareBridgeBaseUrl()`) + tombol tautan **"Atur URL & Format Barcode di Tab Printer"** (memanggil `onOpenPrinterTab?.()`) + checkbox **"Otomatis gunakan printer Local Hardware Bridge saat mode ini aktif"** (`autoUseBridgePrinter`). Ketika user mengklik **Simpan Pengaturan Perangkat** saat `deviceMode === 'AUTO_GATE_BRIDGE'` dan `autoUseBridgePrinter === true`, otomatis perbarui konfigurasi printer lokal (`savePrinterConfig({ ...loadPrinterConfig(), mode: 'HARDWARE_BRIDGE' })`) dan pastikan koneksi Bridge aktif.
       - **3 Toggle Pengaturan Mode 3** (tombol switch `role="switch"` min-h `44px`):
         1. **"Otomatis Cetak Karcis & Buka Portal Masuk (CH1) saat Tombol Arcade Ditekan"** (`autoPrintAndOpenEntry`, default ON)
         2. **"Otomatis Buka Portal Keluar (CH2) saat Pembayaran Diselesaikan"** (`autoOpenExitGate`, default ON)
         3. **"Notifikasi Suara & Toast saat Kendaraan Masuk di Latar Belakang"** (`backgroundEntryNotify`, default ON)
       - **Input Jeda Anti-Spam (Cooldown) Pemicu Tombol Masuk**: default `3` detik (`1–15` detik, dikunci dengan `clampAutoGateCooldownSeconds`).
       - **Panel Diagnostik Cepat Hardware Bridge**:
         * Menampilkan ringkasan status live Bridge (WebSocket, Arduino COM port, nama printer aktif) dari `subscribeBridgeStatus`.
         * 3 tombol uji langsung (`min-h-[44px]` dengan state loading & feedback jelas):
           - **"Tes Buka Portal Masuk (CH1)"** -> `openEntryGate()` (`POST /api/gate/open-entry`)
           - **"Tes Buka Portal Keluar (CH2)"** -> `openExitGate()` (`POST /api/gate/open-exit`)
           - **"Tes Cetak Karcis"** -> `testBridgePrint(...)` (`POST /api/printer/test`)
    4. Pastikan seluruh pengaturan Mode 1 (`STAFF`) dan Mode 2 (`DISPENSER`: Opsi A/B, Panel Uji Tombol Keyboard/Gamepad, Paper Roll Counter, Denda Karcis Hilang global) tetap berjalan 100% tanpa regresi.
    AVOID: Menyimpan konfigurasi Mode 3 ke D1 SQLite because seluruh pengaturan per perangkat wajib disimpan lokal di `localStorage` tanpa konsumsi kuota D1.
  </action>
  <verify>npm run typecheck</verify>
  <done>Opsi ke-3 `AUTO_GATE_BRIDGE` beserta seluruh toggle, cooldown 3 detik, sinkronisasi printer Bridge, dan Panel Diagnostik Cepat CH1/CH2/Tes Cetak bekerja rapi dan responsif.</done>
</task>

<task type="auto">
  <name>Tambahkan indikator status Bridge/Hardware real-time di Top Header Bar (AppShell.tsx) & wiring SettingsPage.tsx</name>
  <files>src/components/layout/AppShell.tsx, src/pages/SettingsPage.tsx</files>
  <action>
    1. Perbarui `src/components/layout/AppShell.tsx`:
       - Tambahkan prop opsional `onOpenHardwareSettings?: () => void`.
       - Pantau apakah mode Bridge relevan (`shouldAutoConnectBridge()`), dengarkan `PRINTER_CONFIG_CHANGED_EVENT` dan `DISPENSER_CONFIG_CHANGED_EVENT`, serta berlangganan `subscribeBridgeStatus` dari `src/services/hardwareBridgeClient.ts`.
       - Saat printer `HARDWARE_BRIDGE` atau mode `AUTO_GATE_BRIDGE` aktif:
         * Gantikan badge statis `"Printer USB Siap"` di Top Header Bar dengan tombol status *real-time* yang dapat diklik (`onClick={() => onOpenHardwareSettings?.()}`):
           - **Hijau** (`wsConnected && arduinoConnected`): `Bridge Siap • [${printerModeLabel}] • Arduino OK` (mis. `Bridge Siap • [USB] • Arduino OK` atau `[LAN]` / `[SIM]`)
           - **Kuning/Amber** (`wsConnected && !arduinoConnected`): `Bridge Terhubung • Arduino Terputus`
           - **Merah** (`!wsConnected`): `Hardware Bridge Terputus`
         * Tampilkan versi lengkap di `lg:` dan versi kompak (titik status + label singkat `Bridge OK` / `Arduino Putus` / `Bridge Putus`) pada `sm:`/`md:` tanpa menyebabkan horizontal overflow di Mobile (`390px`) maupun Tablet (`768px`).
       - Saat mode Bridge tidak aktif, tampilkan badge printer sesuai metode aktif (`WebUSB` / `Bluetooth BLE` / `RawBT Android` / `Browser Print`).
    2. Perbarui `src/pages/SettingsPage.tsx`:
       - Teruskan prop `onOpenPrinterTab={() => setActiveTab('printer')}` ke `<DispenserConfigTab />` agar tombol tautan sinkronisasi URL Bridge dapat langsung memindahkan user ke Tab Konfigurasi Printer Thermal.
    AVOID: Melakukan polling REST dari `AppShell.tsx` because seluruh status live sudah diterima melalui subscription WebSocket.
  </action>
  <verify>npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build</verify>
  <done>Top Header Bar menampilkan indikator status Bridge/Hardware real-time (Hijau/Kuning/Merah) yang klikable ke Pengaturan Printer, dan `npm run typecheck` + `npm run build` lulus tanpa error.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] Tab Konfigurasi Printer Thermal memiliki metode ke-5 `HARDWARE_BRIDGE` lengkap dengan input URL, `barcodeMode`, status live, dan tombol Tes Bridge
- [ ] Tab Mode Dispenser & Perangkat memiliki opsi ke-3 `AUTO_GATE_BRIDGE` lengkap dengan toggle, cooldown 3 detik, dan Panel Diagnostik Cepat CH1/CH2/Tes Cetak
- [ ] Top Header Bar menampilkan badge Hijau/Kuning/Merah real-time yang klikable ke Pengaturan
- [ ] `npm run typecheck` dan `npm run build` lulus tanpa error
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
