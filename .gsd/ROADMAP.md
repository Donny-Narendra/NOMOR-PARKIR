# ROADMAP.md

> **Current Phase**: Phase 17 Verified (26/26 must-haves)
> **Milestone**: v1.0

## Must-Haves (from SPEC)
- [x] Integrasi fidelitas penuh dari 5 layar desain Google Stitch (`projects/7557117105333144117`) + `NetworkStatusBadge.tsx` tanpa merombak tema visual.
- [x] Skema 5 tabel Cloudflare D1 (`users`, `vehicle_types`, `shifts`, `parking_transactions`, `monthly_summaries`) + index & seed awal.
- [x] Auth JWT (`jose`) dengan HttpOnly Cookie, hashing Web Crypto API (PBKDF2/SHA-256), dan RBAC Middleware (`ADMIN`, `PENGAWAS`, `PETUGAS`).
- [x] Workspace Pos Parkir (Entry/Exit, keyboard shortcut `1-4`, `Enter`, `F2`), Manajemen Shift & Rekonsiliasi, serta Cetak Printer Thermal `58mm`/`80mm`.
- [x] Dukungan Offline-First PWA (`vite-plugin-pwa` + `Dexie.js`), binding `NetworkStatusBadge.tsx` ke `useOfflineSync`, dan endpoint idempoten `POST /api/sync/batch`.
- [x] Dashboard Laporan (`monthly_summaries` + transaksi bulan berjalan), Tutup Buku Bulanan (`POST /api/reports/rollup`), Export CSV/Excel/PDF client-side, dan verifikasi build Cloudflare Pages.
- [x] Responsive UI tanpa horizontal overflow pada Mobile Android (360px–430px), Tablet (768px), dan Desktop (1440px) di seluruh 5 halaman.
- [x] Cetak instan 1 klik di HP Android untuk printer thermal Bluetooth Classic/SPP & BLE (`58mm`/`80mm`) secara 100% offline via jembatan RawBT (`rawbt:base64,...`) tanpa mengubah D1 API, Dexie.js, maupun mode cetak PC (`webusb`, `bluetooth`, `browser_kiosk`).
- [x] Admin UI **Bersihkan Rincian Bulan Lama (Safe D1 Purge)** khusus role `ADMIN` dengan 4 pengaman server-side agar kuota Cloudflare D1 tetap di bawah 500 MB tanpa memengaruhi angka laporan di `monthly_summaries`.
- [x] Admin UI **Hard Delete Rincian Bulan Lama (Auto-Backup Excel .xlsx) & Kartu Pemantau Storage D1** khusus role `ADMIN` (tanpa soft delete, tanpa `VACUUM`, fail-safe auto-backup `.xlsx` client-side, serta kartu monitoring pemakaian D1 terhadap batas 500 MB).
- [x] **Multi-Device Safeguards**: Single-Session Login (1-row PK lookup D1 + `SESSION_REPLACED` aman offline tanpa menghapus `sync_queue`), Anti-Double Exit (`409 Conflict` & idempotent `skipped_already_completed`), Anti-Double Open Shift (`409` + data shift aktif), dan Nomor Karcis 6 digit angka murni (`[1-9][1-9]` + `0001`–`9999`).
- [x] **Log Audit Pembatalan (`CANCELLED`) & Karcis Gratis/VIP**: Pencatatan wajib alasan, petugas pelaksana, nominal tarif yang batal/digratiskan pada tabel permanen `exception_audit_logs` (tahan hard delete), dukungan offline `sync_queue` (`CANCEL`), serta verifikasi/persetujuan `PENGAWAS` & `ADMIN` (`PENDING_REVIEW` -> `APPROVED` / `FLAGGED`).
- [x] **Cetak Ulang Karcis (Reprint) dengan Label DUPLIKAT**: Cetak ulang karcis berstatus `PARKED` langsung dari daftar **SEDANG PARKIR** secara 100% offline dengan label seragam `[CETAK ULANG / DUPLIKAT]` di Browser Print (`@media print`), WebUSB/Web Bluetooth (ESC/POS), dan Bluetooth Android (RawBT), cooldown 2 detik, serta pencatatan audit ringan `reprint_count` non-blocking.
- [x] **Peringatan Kendaraan Menginap (PARKED > 24 Jam)**: Deteksi durasi parkir lintas hari 100% di sisi browser (zero extra D1 cost, tanpa migrasi SQL, tanpa API polling — UI timer lokal 60 detik), filter pill `Menginap >24 Jam`, badge peringatan Amber di Desktop & Mobile (`390px`), banner info di panel pembayaran keluar, serta indikator ringkas untuk Pengawas/Admin di Manajemen Shift dengan tautan cepat `?filter=overnight`.
- [x] **Ringkasan Tutup Shift 1-Klik ke WhatsApp**: Tombol **Rekap WA** (`https://wa.me/?text=...`, tanpa API pihak ketiga, zero extra D1 cost, tanpa migrasi SQL) dan **Salin Teks** pada halaman Manajemen Shift khusus `PENGAWAS` & `ADMIN` untuk shift berstatus `VERIFIED` (serta tombol cepat tepat setelah klik **Verifikasi Shift**), lengkap dengan format Rupiah, selisih kas (`COCOK`/`KURANG`/`LEBIH`), total pendapatan (`Tunai Sistem + QRIS`), audit VIP & Pembatalan, dan responsif di Desktop hingga Mobile Android (`390px`).
- [x] **Hybrid Entry System (Push Button Dispenser Opsi A & B, QR Code 6 Digit, & Kiosk Safeguards)**: Penggabungan mode **"Karcis dari Petugas"** dan **"Mode Dispenser Mandiri (Push Button)"** dalam satu aplikasi dengan migrasi D1 (`0008_hybrid_dispenser_support.sql`), API masuk & sync hybrid idempoten (`skipped_already_claimed`), pengaturan global denda karcis hilang (`app_settings`), QR Code 6 digit native ESC/POS (`GS ( k`) & offline SVG Browser Print, Tab Pengaturan *"Mode Dispenser & Perangkat"* (`localStorage`, Panel Uji Tombol Keyboard/Gamepad API, Paper Roll Counter), serta layar penuh Kiosk Dispenser (`/dispenser`) dengan Auto-Open Shift `Rp 0`, Release-Required Lock, Cooldown anti-spam, Audio Feedback, Screen Wake Lock, dan 0 API polling.
- [x] **Hybrid Exit Workspace (Scan QR, Penentuan Kategori, Klaim Dispenser Offline, Karcis Hilang, & Akselerasi Kasir)**: Penyempurnaan Panel Keluar Pos Parkir dan Log Audit agar mendukung karcis Petugas maupun Dispenser Opsi A/B secara cepat dan aman, lengkap dengan scan QR (USB Scanner & kamera `BarcodeDetector` + fallback `jsqr`), penentuan kategori `1`–`4` & anti-downgrade (`DOWNGRADE` audit), tombol pecahan uang cepat + hitung kembalian, kartu QRIS kontras tinggi, klaim darurat dispenser offline (`exit-offline-claim` + sync `OFFLINE_CLAIM`), penanganan karcis hilang + denda (`lost-ticket` + `LOST_TICKET` audit), pembersihan massal karcis dispenser iseng (`bulk-cancel-dispenser`), pengaturan denda di Master Tarif, serta indikator pasif dispenser (zero polling).
- [x] **Local Hardware Bridge & TCP 9100 Simulator (Dual Printer Mode: USB Thermal & LAN Thermal)**: Layanan lokal ringan di folder terisolasi `hardware-bridge/` (terpisah penuh dari build Cloudflare Pages) untuk PC loket Windows yang menghubungkan Arduino Nano (`ENTRY_PRESSED`, `OPEN_ENTRY`, `OPEN_EXIT` + auto-detect VID & auto-reconnect) dan Printer Thermal melalui 1 sumber ESC/POS (`src/escpos.js`) dalam 3 mode dapat dipindah instan (`usb` Windows Raw Spooler tanpa Zadig/node-gyp, `lan` TCP Port 9100, dan `simulator` TCP `127.0.0.1:9100`), prinsip fail-safe cetak-baru-buka (HTTP `502` jika cetak gagal), CORS + Private Network Access, serta Panel Uji Meja offline (`public/index.html`).
- [x] **Integrasi Frontend ke Local Hardware Bridge & Mode Bisnis 3 (Gerbang Otomatis Terpadu 1 PC Loket)**: Metode printer ke-5 `HARDWARE_BRIDGE` (URL Bridge lokal, format kode pindai QR/Code 128/Keduanya, status live, tes cetak via Bridge, kompatibel mundur dengan `local_bridge` Desktop), Mode Operasional ke-3 `AUTO_GATE_BRIDGE` (pengaturan & Panel Diagnostik Cepat CH1/CH2), service global `src/services/hardwareBridgeClient.ts` + indikator status real-time di header + pengaman `beforeunload`, alur latar belakang `ENTRY_PRESSED` fail-safe cetak-baru-buka tanpa mencuri fokus kasir & tanpa karcis menggantung, penyempurnaan Workspace Pos Keluar (layout 1 PC loket, auto-fokus `F2`, kartu seluruh jenis kendaraan aktif `1`–`9`, buka Portal Keluar CH2 otomatis, & tombol Buka Portal Darurat CH1/CH2 tercatat di `exception_audit_logs` `GATE_OVERRIDE`), serta dukungan ESC/POS Barcode Code 128 (`GS k 73`) & `POST /api/printer/print` di `hardware-bridge/`.

## Phases

### Phase 1: Fondasi Proyek, Database D1, Auth & Master Data
**Status**: ✅ Complete
**Objective**: Menyiapkan proyek Vite + React + TypeScript (strict) + Tailwind CSS, konfigurasi Wrangler & Cloudflare D1 (migrasi 5 tabel SQL + seed `users` & `vehicle_types`), sistem Auth JWT (`jose` + HttpOnly Cookie + Web Crypto PBKDF2) & RBAC Middleware, serta mengintegrasikan Halaman Login dan Tab Pengaturan (CRUD Master Tarif Kendaraan & Manajemen Pengguna) sesuai desain Google Stitch.
**Deliverables**:
- Konfigurasi proyek (`package.json`, `tsconfig.json` strict, Tailwind CSS, `wrangler.toml`)
- File migrasi SQL D1 (`0001_init.sql`) + seed data (`vehicle_types` & user awal)
- Cloudflare Pages Functions: `/api/auth/*`, `/api/master/vehicles`, `/api/users` + RBAC middleware
- UI Halaman Login & Halaman Pengaturan (Tab Master Tarif Kendaraan & Tab Manajemen Pengguna) selaras desain Stitch

### Phase 2: Manajemen Shift, Workspace Pos Parkir & Printer Thermal
**Status**: ✅ Complete
**Objective**: Mengintegrasikan Halaman Manajemen Shift & Rekonsiliasi serta Workspace Pos Parkir (Split View Entry & Exit) dari desain Google Stitch ke Cloudflare D1 API, lengkap dengan keyboard shortcuts operasional (`1-4`, `Enter`, `F2`) dan modul cetak struk thermal `58mm`/`80mm` (WebUSB/WebSerial & Browser Kiosk Print) beserta Tab Konfigurasi Printer Thermal.
**Deliverables**:
- Cloudflare Pages Functions: `/api/shifts/open`, `/api/shifts/:id/close`, `/api/shifts/:id/verify`, `/api/shifts`, `/api/parking/entry`, `/api/parking/active`, `/api/parking/exit`
- UI Manajemen Shift & Rekonsiliasi (Status Shift Aktif, Form Tutup Shift, Tabel Riwayat & Verifikasi Pengawas)
- UI Workspace Pos Parkir (Entry shortcut `1-4` & `Enter`, Exit search `F2`, Tunai/QRIS Statis/VIP alasan wajib)
- Modul Printer Thermal (`58mm`/`80mm`) + Tab Konfigurasi Printer Thermal (`localStorage`/IndexedDB)

### Phase 3: PWA, Offline Queue (Dexie.js) & Idempotent Batch Sync
**Status**: ✅ Complete
**Objective**: Mengaktifkan kapabilitas PWA offline (`vite-plugin-pwa`), membangun database lokal `IndexedDB` (`Dexie.js` `sync_queue` & cache master), menghubungkan [NetworkStatusBadge.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/components/NetworkStatusBadge.tsx) ke hook `useOfflineSync`, dan mengimplementasikan endpoint sinkronisasi idempoten `POST /api/sync/batch` di Cloudflare Pages Functions.
**Deliverables**:
- Konfigurasi `vite-plugin-pwa` (service worker caching untuk shell aplikasi pos parkir)
- Skema `Dexie.js` untuk `sync_queue` dan penyimpanan lokal transaksi offline (UUID v4)
- Hook `useOfflineSync` terhubung ke `NetworkStatusBadge.tsx` di Top Header Bar (online/offline/syncing + trigger sync manual)
- Endpoint `POST /api/sync/batch` yang aman terhadap duplikasi (idempotent)

### Phase 4: Dashboard Laporan, Tutup Buku Bulanan, Export & Verifikasi Build
**Status**: ✅ Complete
**Objective**: Mengintegrasikan Dashboard & Laporan Keuangan dari desain Google Stitch (`GET /api/reports/dashboard` gabungan `monthly_summaries` + `parking_transactions` bulan berjalan), mengimplementasikan fitur Tutup Buku Bulanan (`POST /api/reports/rollup`), menambahkan Export CSV, Excel, dan PDF di sisi klien, serta memverifikasi typecheck dan production build Cloudflare Pages.
**Deliverables**:
- Cloudflare Pages Functions: `GET /api/reports/dashboard` & `POST /api/reports/rollup`
- UI Dashboard & Laporan Keuangan (4 Kartu KPI, Bar Chart Tren Pendapatan Bulanan, Rincian Jenis Kendaraan, Tabel Transaksi Bulan Berjalan + filter & pagination)
- Modul Export client-side (CSV, Excel, PDF)
- Verifikasi akhir (`tsc --noEmit`, `vite build`, dan pengujian lokal `wrangler pages dev`)

### Phase 5: Responsive UI Refactor (Desktop, Tablet, & Mobile Android)
**Status**: ✅ Complete
**Objective**: Merefaktor layout seluruh 5 halaman dan App Shell agar responsif penuh tanpa *horizontal overflow* di Mobile Android (`360px–430px`), Tablet (`768px`), dan Desktop (`1440px`), dengan tetap mempertahankan 100% Design System NOMOR-PARKIR, logika API Cloudflare D1 (`/functions/api/`), skema SQL, Dexie.js offline sync, serta shortcut keyboard desktop (`1-4`, `Enter`, `F2`).
**Deliverables**:
- App Shell responsif (Desktop sidebar `220px`, Tablet mini-sidebar `64px` + drawer toggle, Mobile bottom nav `h-16` + `pb-20` + `NetworkStatusBadge` kompak)
- LoginPage (`min-h-dvh`, `max-w-[420px] mx-4`, `min-h-12`)
- PosWorkspacePage (Desktop Split View + shortcuts, Mobile/Tablet Segmented Tab + Card List `md:hidden` + Payment bottom-sheet)
- ShiftsPage (`grid-cols-2 lg:grid-cols-4`, `inputMode="numeric"`, Stacked Audit Cards di mobile)
- ReportsPage (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`, chart `min-w-0`, Export dropdown di mobile, Card List transaksi)
- SettingsPage (tab horizontal `overflow-x-auto whitespace-nowrap`, Card List tarif & pengguna di mobile, stacked Printer Thermal preview `< lg`)

### Phase 6: Android Bluetooth 1-Click Print (RawBT ESC/POS)
**Status**: ✅ Verified
**Objective**: Menambahkan opsi cetak instan 1 klik untuk petugas yang menggunakan PWA NOMOR-PARKIR di HP Android dengan printer thermal Bluetooth (Bluetooth Classic/SPP maupun BLE, kertas `58mm` & `80mm`) melalui aplikasi jembatan RawBT (`rawbt:base64,...`) yang bekerja 100% offline, tanpa mengubah logika API Cloudflare D1, IndexedDB (`Dexie.js`), maupun mode cetak PC yang sudah berjalan (`webusb`, `bluetooth`, `browser_kiosk`).
**Deliverables**:
- ESC/POS pure byte builder (`src/utils/escposBuilder.ts`) dengan dukungan lebar kertas `58mm` (32 char/baris) & `80mm` (48 char/baris), Init (`0x1B 0x40`), Bold + Double Height untuk Nomor Karcis & Plat Nomor, dukungan Tarif Flat / Status VIP, dan Partial Cut (`0x1D 0x56 0x41 0x03`)
- Adapter cetak RawBT (`src/utils/rawbtPrinter.ts`) dengan konversi `Uint8Array` -> Base64 chunked anti-`RangeError`, pemicu URI `rawbt:base64,<payload>`, dan deteksi perangkat Android (`navigator.userAgent`)
- Pembaruan Tab Konfigurasi Printer Thermal (`PrinterConfigTab.tsx`) dengan opsi radio **"Bluetooth Android (RawBT 1-Klik)"**, persistensi mode `RAWBT` ke `localStorage`, dan Tes Cetak Karcis langsung ke RawBT
- Integrasi `PosWorkspacePage.tsx` & `src/lib/printer.ts` untuk cetak karcis masuk dan struk keluar 1 klik via `printViaRawBT` tanpa membuka dialog Browser Print
- Unit test otomatis (`tests/escposRawbt.test.ts`) memverifikasi byte ESC/POS `58mm` & `80mm`, konversi Base64, dan deteksi Android

### Phase 7: Admin UI: Bersihkan Rincian Bulan Lama (Safe D1 Purge)
**Status**: ✅ Complete
**Objective**: Menambahkan tombol khusus **"Bersihkan Rincian Bulan Lama"** beserta modal konfirmasi responsif di halaman Dashboard Admin (`ReportsPage.tsx`) dan endpoint API khusus `ADMIN` (`GET /api/reports/purgeable-months` & `POST /api/reports/purge`) agar Admin dapat menghapus rincian transaksi bulan lalu di `parking_transactions` yang sudah berhasil di-rollup ke `monthly_summaries` langsung dari UI tanpa terminal, menjaga kuota penyimpanan Cloudflare D1 tetap di bawah 500 MB tanpa mengubah angka laporan.
**Deliverables**:
- Tipe domain TypeScript ketat (`PurgeableMonthItem`, `PurgePayload`, `PurgeResponse`) di `src/types/domain.ts` dan method client di `src/lib/api.ts`
- Cloudflare Pages Function `GET /api/reports/purgeable-months` (khusus `ADMIN`) mengembalikan daftar bulan lalu yang sudah memiliki baris di `monthly_summaries` dan masih memiliki baris rincian `status != 'PARKED'` di `parking_transactions`
- Cloudflare Pages Function `POST /api/reports/purge` (khusus `ADMIN`) dengan 4 pengaman wajib server-side: validasi `YYYY-MM` & tolak `>= current_month` (`400`), cek eksistensi `monthly_summaries` (`409`), hapus aman `WHERE billing_month = ? AND status != 'PARKED'`, kembalikan `{ success: true, billing_month, deleted_rows }`
- Tombol **"Bersihkan Rincian Bulan Lama"** (outline danger + ikon tempat sampah, khusus `ADMIN`) di sebelah **"Tutup Buku Bulanan"** dan modal konfirmasi responsif (`PurgeOldDetailsModal.tsx`) sesuai Design System NOMOR-PARKIR (Slate 50/900, Danger Red `#DC2626`)
- Verifikasi empiris (`npm run typecheck`, `npm run typecheck:functions`, `npm run build`, dan uji `curl` D1 lokal: `403`, `400`, `409`, serta `200` dengan angka `GET /api/reports/dashboard` 100% identik sebelum vs sesudah purge)

### Phase 8: Admin UI: Hard Delete Rincian Bulan Lama (Auto-Backup Excel .xlsx) & Kartu Pemantau Storage D1
**Status**: ✅ Verified
**Objective**: Menyediakan fitur **Hard Delete** permanen (tanpa soft delete dan tanpa `VACUUM`) bagi `ADMIN` untuk membersihkan rincian transaksi bulan lama yang sudah di-rollup dengan **Auto-Backup Excel (`.xlsx`)** fail-safe di sisi browser sebelum penghapusan, serta menambahkan **Kartu Pemantau Storage Cloudflare D1** di Dashboard Admin untuk memantau pemakaian ruang terhadap batas 500 MB secara real-time.
**Deliverables**:
- Cloudflare Pages Function `GET /api/reports/storage-status` (khusus `ADMIN`) mengembalikan ukuran DB aktual (`meta.size_after` + fallback `PRAGMA page_count * PRAGMA page_size`), persentase terhadap 500 MB, serta hitungan baris tabel utama (`total_transactions`, `current_month_transactions`, `purgeable_old_transactions`, `monthly_summaries`, `shifts`)
- Pembaruan `POST /api/reports/purge` (khusus `ADMIN`) mengembalikan `db_size_bytes_after` pasca Hard Delete permanen (`DELETE FROM parking_transactions WHERE billing_month = ? AND status != 'PARKED'`) tanpa `VACUUM`, berdampingan dengan `GET /api/reports/purgeable-months` dan `GET /api/reports/export-month`
- Generator backup Excel client-side (`src/utils/exportMonthBackupXlsx.ts`) menggunakan `xlsx` (SheetJS) dengan 2 worksheet (`Rangkuman Bulanan` + baris Total & `Rincian Transaksi` dengan nominal bertipe `number` dan auto-fit column width)
- Kartu Informasi **"Penyimpanan Database (Cloudflare D1)"** (`src/components/D1StorageCard.tsx`, khusus `ADMIN`) di `ReportsPage.tsx` lengkap dengan progress bar dinamis (Hijau `< 60%`, Amber `60%–85%`, Merah `> 85%`), rincian jumlah baris, tombol aksi langsung dengan badge baris siap hapus, dan auto-refresh pasca purge
- Pembaruan modal konfirmasi Hard Delete (`src/components/PurgeOldDetailsModal.tsx`) dengan peringatan permanen, alur progres 2 tahap fail-safe (unduh `.xlsx` -> jeda `500ms` -> hard delete), dan verifikasi empiris (`npm run typecheck`, `npm run build`, uji `curl` D1 lokal, dan uji unduh `.xlsx`)

### Phase 9: Multi-Device Safeguards: Single-Session Login, Anti-Double Exit & 2-Digit Numeric Device Prefix
**Status**: ✅ Verified
**Objective**: Mencegah konflik data shift, pembayaran keluar ganda, dan bentrok nomor karcis apabila satu akun tidak sengaja digunakan di lebih dari satu perangkat secara bersamaan, dengan tetap menjaga efisiensi kuota Cloudflare D1 (1 row read via Primary Key lookup), keamanan antrean offline `Dexie.js` (`sync_queue`), serta format nomor karcis 6 digit angka murni.
**Deliverables**:
- Migrasi Cloudflare D1 `migrations/0004_add_active_session.sql` (`ALTER TABLE users ADD COLUMN active_session_id TEXT;`) diterapkan ke D1 lokal
- Pengaman Single-Session Login di `/functions/api/auth/*` & `auth-middleware.ts` (`sid` di JWT `jose`, Primary Key lookup `SELECT active_session_id, is_active FROM users WHERE id = ?`, HTTP `401` dengan `code: 'SESSION_REPLACED'`, serta conditional NULL saat logout)
- Penanganan `SESSION_REPLACED` di Frontend (`src/lib/api.ts`, `useOfflineSync.ts`, `AuthContext.tsx`, `LoginPage.tsx`, `App.tsx`) yang menghentikan auto-retry tanpa menghapus `sync_queue` di IndexedDB dan menampilkan peringatan jelas di halaman Login
- Validasi atomik Anti-Double Exit (`POST /api/parking/exit` dengan `WHERE id = ? AND status = 'PARKED'` & `meta.changes` -> `409 Conflict`), sinkronisasi batch idempoten (`POST /api/sync/batch` dengan `skipped_already_completed`), dan Anti-Double Open Shift (`POST /api/shifts/open` -> `409 Conflict` beserta data shift `OPEN`)
- Helper identitas perangkat `src/utils/devicePrefix.ts` (`11`–`99`, regex `/^[1-9][1-9]$/`, reset harian `0001`–`9999`), generator nomor karcis 6 digit angka murni online & offline (tanpa `PK` dan tanpa `-`), pengaturan prefix di `PrinterConfigTab.tsx`, serta kompatibilitas pencarian Pos Keluar (`F2`) dan cetak thermal (WebUSB, Browser Print, RawBT)

### Phase 10: Log Audit Pembatalan (CANCELLED) & Karcis Gratis/VIP
**Status**: ✅ Complete
**Objective**: Menutup celah kebocoran pendapatan di lapangan dengan mewajibkan pencatatan alasan, nama petugas pelaksana, nominal tarif yang batal/digratiskan (`normal_rate`), serta verifikasi/persetujuan `PENGAWAS` atau `ADMIN` pada setiap transaksi `CANCELLED` dan `VIP` di tabel permanen `exception_audit_logs` (tahan *hard delete* bulan lama), lengkap dengan dukungan *offline-first* (`Dexie.js` `sync_queue`) dan pagination hemat kuota D1.
**Deliverables**:
- Migrasi Cloudflare D1 `migrations/0005_add_exception_audit_logs.sql` (kolom `cancel_reason`, `cancelled_by`, `cancelled_at` pada `parking_transactions` serta tabel permanen `exception_audit_logs` + index `idx_audit_month_type`, `idx_audit_review_status`, `idx_audit_shift`) diterapkan ke D1 lokal
- Backend API `/functions/api/parking/cancel.ts`, pembaruan `/api/parking/exit.ts` & `/api/sync/batch.ts` (auto-log `VIP` & dukungan offline `CANCEL` idempoten), `/api/audit/exceptions.ts` (filter & pagination `LIMIT`/`OFFSET`), `/api/audit/exceptions/[id]/review.ts` (khusus `PENGAWAS` & `ADMIN`), serta hitungan `cancelled_count` & `pending_review_count` di `/api/shifts`
- UI Workspace Pos Parkir (`PosWorkspacePage.tsx` + `CancelTicketModal.tsx`) dengan tombol sekunder "Batalkan" & modal alasan wajib, serta integrasi badge audit di `ShiftsPage.tsx`
- Halaman/Tab **Log Audit Pembatalan & VIP** khusus `PENGAWAS` & `ADMIN` (3 kartu ringkasan, filter bar responsif, Export Excel `.xlsx`, tabel desktop & card list mobile dengan aksi cepat "Setujui" & "Tandai Mencurigakan", terhubung dari link "Lihat Audit" di Kartu KPI VIP `ReportsPage.tsx`)
- Verifikasi empiris (`npm run typecheck`, `npm run typecheck:functions`, `npm run build`, uji `curl` D1 lokal, `EXPLAIN QUERY PLAN` menggunakan `idx_audit_month_type`, dan responsivitas `390px`/`768px`/`1440px`)

### Phase 11: Cetak Ulang Karcis (Reprint) dengan Label DUPLIKAT
**Status**: ✅ Complete
**Objective**: Memungkinkan petugas mencetak ulang karcis kendaraan yang masih berstatus `PARKED` langsung dari daftar **SEDANG PARKIR** secara 100% offline (tanpa membuat transaksi baru atau mengubah `ticket_number`), dengan penanda audit `[CETAK ULANG / DUPLIKAT]` yang konsisten di seluruh mode cetak (`browser_kiosk`, `webusb`, `bluetooth`, dan `RAWBT`), menjaga Hero Block Nomor Karcis 6 digit tetap utuh di kertas `58mm` & `80mm`, serta pencatatan audit ringan `reprint_count` non-blocking.
**Deliverables**:
- Pembaruan ESC/POS byte builder (`src/utils/escposBuilder.ts`) & Browser Print HTML (`src/lib/printer.ts`) dengan parameter opsional `isReprint?: boolean` dan `reprintTime?: string` (penanda `*** [CETAK ULANG / DUPLIKAT] ***` / `[CETAK ULANG / DUPLIKAT]` di bawah `KARCIS PARKIR RESMI` dan `Dicetak ulang: DD/MM HH:mm` di atas footer)
- Unit test otomatis di `tests/escposRawbt.test.ts` untuk `isReprint: false` vs `isReprint: true` pada `58mm` & `80mm` (ESC/POS dan Browser Print)
- Migrasi Cloudflare D1 `migrations/0006_add_reprint_count.sql` (`reprint_count INTEGER NOT NULL DEFAULT 0`), endpoint ringan `POST /api/parking/reprint` (`functions/api/parking/reprint.ts`, 1 row write), tipe domain ketat (`src/types/domain.ts`), dan method client `api.parking.reprint` (`src/lib/api.ts`)
- Tombol **Cetak Ulang** responsif di `src/pages/PosWorkspacePage.tsx` (ikon printer + tooltip di tabel Desktop, tombol kompak di Card List Mobile Android tanpa overflow), toast notifikasi cepat, cooldown 2 detik anti-double-click, dan fire-and-forget audit saat online

### Phase 12: Peringatan Kendaraan Menginap (PARKED > 24 Jam)
**Status**: ✅ Complete
**Objective**: Menambahkan badge peringatan warna Amber dan filter khusus **"Menginap (>24 Jam)"** pada daftar **SEDANG PARKIR** di Workspace Pos Parkir serta indikator ringkas bagi Pengawas/Admin di Manajemen Shift agar kendaraan yang menginap lintas hari atau karcis yang lupa diproses keluar segera terdeteksi, 100% dihitung di sisi browser (zero extra D1 query, tanpa migrasi SQL, tanpa API polling).
**Deliverables**:
- Helper durasi parkir murni (`src/utils/parkingDuration.ts`: `OVERNIGHT_THRESHOLD_MS`, `isOvernightParked`, `formatParkedDuration`, `formatEntryDateTimeShort`, `formatEntryDateTimeFull`) + unit test (`tests/parkingDuration.test.ts`)
- Filter pill responsif (`Semua` & `Menginap >24 Jam` dengan aksen Amber + urutan terlama di atas), UI timer lokal 60 detik (`nowMs`, 0 API request), penanda baris/kartu Amber (`bg-amber-50/60`, `border-l-4 border-l-amber-500`, badge `Menginap • {durasi}`), dan banner info Amber di panel pembayaran keluar pada `src/pages/PosWorkspacePage.tsx`
- Banner peringatan ringkas Amber untuk `PENGAWAS` & `ADMIN` di `src/pages/ShiftsPage.tsx` (1x baca saat mount dari `/api/parking/active` atau `Dexie.js` tanpa polling) dan dukungan tautan cepat `?filter=overnight` di `src/App.tsx`

### Phase 13: Ringkasan Tutup Shift 1-Klik ke WhatsApp
**Status**: ✅ Complete
**Objective**: Menambahkan tombol **"Bagikan Rekap ke WhatsApp"** (**Rekap WA**) dan opsi **"Salin Teks"** pada halaman **Manajemen Shift** agar `PENGAWAS` dan `ADMIN` dapat langsung mengirim ringkasan shift yang sudah terverifikasi (`VERIFIED`) — termasuk sesaat setelah klik **Verifikasi Shift** — ke grup WhatsApp pengelola dalam 1 klik tanpa biaya API pihak ketiga, zero extra D1 query, tanpa migrasi SQL, dan tanpa tipe `any`.
**Deliverables**:
- Helper murni `src/utils/whatsappShiftRecap.ts` (`ShiftRecapInput`, `formatRupiahId`, `buildShiftRecapText`, `buildWhatsAppShareUrl`, `openWhatsAppRecap`, `copyRecapToClipboard`) dengan format markdown WhatsApp (`*tebal*`), fallback nama tempat wisata (`loadPrinterConfig().venueName` -> `NOMOR-PARKIR`), label selisih kas (`COCOK`/`KURANG`/`LEBIH`), `Total Pendapatan (Tunai Sistem + QRIS)`, audit `vip_count` & `cancelled_count`, serta baris catatan kondisional.
- Unit test otomatis `tests/whatsappShiftRecap.test.ts` memverifikasi format Rupiah, selisih kas negatif/nol/positif, `vip_count` & `cancelled_count`, fallback `placeName`, serta keamanan encoding `encodeURIComponent` untuk `&`, `+`, dan `\n`.
- Integrasi UI di `src/pages/ShiftsPage.tsx` khusus `PENGAWAS` & `ADMIN`: tombol hijau **Rekap WA** + tombol ikon **Salin Teks** (dengan toast *"Rekap shift berhasil disalin ke clipboard"*) pada Tabel Desktop & Card List Mobile (`390px`, tanpa horizontal overflow) untuk shift `VERIFIED`, serta tombol cepat **"Bagikan Rekap ke WhatsApp"** & **"Salin Teks"** tepat setelah sukses `POST /api/shifts/:id/verify`.

### Phase 14: Hybrid Entry System: Mode Push Button Dispenser (Opsi A & B), QR Code 6 Digit, & Kiosk Safeguards
**Status**: ✅ Verified (5/5 plans executed; 25/25 must-haves verified in `.gsd/phases/14/VERIFICATION.md`)
**Depends on**: Phase 13
**Objective**: Menggabungkan model **"Karcis dari Petugas"** (input plat nomor & jenis kendaraan manual) dengan model **"Karcis dari Dispenser"** (mandiri 1 tombol fisik/sentuh untuk Opsi A Umum & Opsi B Jalur Terkunci) dalam satu aplikasi **NOMOR-PARKIR**, dilengkapi QR Code 6 digit pada seluruh output cetak (ESC/POS native, RawBT, & Browser Print offline), Gamepad API untuk tombol arcade USB, Audio Feedback, Screen Wake Lock, Penghitung Sisa Kertas lokal, serta pengaturan global denda karcis hilang di Cloudflare D1 tanpa merusak sistem lama dan tanpa menambah `setInterval` API polling.
**Deliverables**:
- Migrasi Cloudflare D1 `migrations/0008_hybrid_dispenser_support.sql` (rebuild aman `parking_transactions` dengan `entry_source`, `plate_number` & `vehicle_type_id` nullable, seluruh index aktif + `idx_pt_entry_source`; tabel `app_settings` + seed `lost_ticket_fine = '0'`; rebuild aman `exception_audit_logs` memperluas `action_type` ke `'CANCELLED' | 'VIP' | 'LOST_TICKET' | 'DOWNGRADE'`) diterapkan ke D1 lokal
- Pembaruan backend API (`POST /api/parking/entry` hybrid, `POST /api/sync/batch` dengan `skipped_already_claimed`, `LEFT JOIN vehicle_types` di `active.ts`/`exit.ts`/`cancel.ts`/`dashboard.ts`, perluasan `audit/exceptions.ts`, serta endpoint baru `GET/PUT /api/master/settings`)
- Cetak karcis hybrid + QR Code 6 digit pada semua output (`src/utils/escposBuilder.ts` native `GS ( k` Model 2 EC-M, `src/utils/qrCodeSvg.ts` offline lokal, `src/lib/printer.ts` Browser Print, format `STAFF` vs `DISPENSER` Opsi A/B, footer peringatan dispenser + denda hilang, dan unit test `tests/escposRawbt.test.ts`)
- Tab Pengaturan baru **"Mode Dispenser & Perangkat"** (`src/components/settings/DispenserConfigTab.tsx`, `src/utils/dispenserConfig.ts`, `src/utils/kioskAudio.ts`, `src/pages/SettingsPage.tsx`, preview QR di `PrinterConfigTab.tsx`) dengan konfigurasi lokal per perangkat (`localStorage`), Pengaturan Denda Karcis Hilang global (`ADMIN`), Paper Roll Counter, dan Panel Uji Tombol Fisik (`Enter`, `Spasi`, USB Arcade Encoder via Gamepad API)
- Halaman Kiosk Dispenser layar penuh (`src/pages/DispenserKioskPage.tsx` + integrasi routing `/dispenser` & mode otomatis di `src/App.tsx`) dengan Auto-Open Shift `Rp 0` (online & offline UUID), Dark Idle Mode, akses keluar tersembunyi (3x klik pojok / `Ctrl+Shift+S`), Release-Required Lock + Cooldown anti-spam, Audio Feedback (`AudioContext` + `speechSynthesis`), Screen Wake Lock, dan 0 API polling
**Plans**:
- `14-1-PLAN.md` (Wave 1): Migrasi Database D1 Hybrid Dispenser, Tipe Domain Ketat & Null-Safety Frontend
- `14-2-PLAN.md` (Wave 2): Backend API Masuk Hybrid, Idempotent Sync (`skipped_already_claimed`) & Pengaturan Denda D1
- `14-3-PLAN.md` (Wave 2): Cetak Karcis Hybrid + QR Code 6 Digit (ESC/POS `GS ( k`, RawBT, & Browser Print Offline)
- `14-4-PLAN.md` (Wave 3): Konfigurasi Dispenser Lokal, Utilitas Kiosk (Audio/Paper/Gamepad) & Tab Pengaturan
- `14-5-PLAN.md` (Wave 4): Halaman Kiosk Dispenser (`/dispenser`), Auto-Open Shift, Input Safeguards & Integrasi Routing
**Verification**:
- `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus tanpa error (0 tipe `any`)
- Uji migrasi & API di D1 lokal (`wrangler`): `POST /api/parking/entry` dengan `entry_source: 'DISPENSER'` (`plate_number: null`, `vehicle_type_id: null`) sukses tersimpan 6 digit murni; `entry_source: 'STAFF'` tanpa plat nomor tetap ditolak `400 Bad Request`
- Unit test `npm run test:printer` memverifikasi byte ESC/POS QR Code (`0x1D, 0x28, 0x6B`) untuk 6 digit serta format khusus `DISPENSER` Opsi A/B vs `STAFF`
- Uji Kiosk Dispenser di browser: tahan tombol `Enter` 3 detik -> hanya 1 karcis tercetak, cooldown aktif, penghitung kertas berkurang 1, dan 0 request API polling saat layar diam 60 detik

### Phase 15: Hybrid Exit Workspace: Scan QR, Penentuan Kategori, Klaim Dispenser Offline, Karcis Hilang, & Akselerasi Kasir
**Status**: ✅ Verified (4/4 plans executed; 20/20 must-haves verified in `.gsd/phases/15/VERIFICATION.md`)
**Depends on**: Phase 14
**Objective**: Menyempurnakan **Workspace Pos Parkir (Panel Keluar)** dan **Log Audit** agar petugas dapat memproses **"Karcis dari Petugas"** maupun **"Karcis dari Dispenser"** secara cepat dan aman, lengkap dengan scan QR (USB Scanner & kamera), penentuan kategori Opsi A (`1`–`4`) & anti-downgrade, tombol pecahan uang cepat + kembalian, tampilan QRIS kontras tinggi, klaim darurat dispenser offline, penanganan karcis hilang + denda, pembersihan massal karcis dispenser iseng, serta integrasi pengaturan denda & filter/badge Log Audit — tanpa API polling dan tetap 100% keyboard-first serta responsif (`390px`/`768px`/`1440px`).
**Deliverables**:
- Pembaruan `POST /api/parking/exit` & `POST /api/sync/batch` (penentuan `vehicle_type_id` untuk Dispenser Opsi A, upgrade tarif langsung, pengaman Anti-Downgrade wajib `downgrade_reason` + audit `DOWNGRADE`, serta dukungan aksi offline `OFFLINE_CLAIM` idempoten)
- Endpoint baru `POST /api/parking/exit-offline-claim`, `POST /api/parking/lost-ticket` (verifikasi STNK, tutup 1 karcis dispenser `PARKED` tertua hari ini atau insert baru + denda dari `app_settings` + audit atomik `LOST_TICKET`), `POST /api/parking/bulk-cancel-dispenser` (khusus `PENGAWAS` & `ADMIN`), dan perluasan ringkasan `GET /api/audit/exceptions`
- Kartu pengaturan **"Tarif Denda Karcis Hilang (Rp)"** di `VehicleRatesTab.tsx` (`ADMIN`), badge & filter **`KARCIS HILANG`** (Amber) & **`TURUN KATEGORI`** (Oranye) di `ExceptionAuditTab.tsx` + Export Excel `.xlsx`, serta komponen modal `QrScannerModal.tsx` (`BarcodeDetector` + fallback lokal `jsqr`) & `LostTicketModal.tsx`
- Upgrade `PosWorkspacePage.tsx` & `OfflineClaimModal.tsx`: deteksi cepat USB QR Scanner di `F2` + tombol kamera **Scan QR**, badge `Petugas`/`Dispenser` + filter pill `Dispenser ({count})` + multi-select **"Bersihkan Karcis Iseng"**, panel pembayaran (grid `1`–`4` Opsi A, tombol **"Ubah Jenis"** + alasan downgrade, tombol pecahan uang cepat + kembalian `text-2xl`, kartu QRIS kontras tinggi), banner **Klaim Karcis Dispenser Offline**, tombol Amber **Karcis Hilang**, serta indikator pasif aktivitas dispenser hari ini (zero polling)
**Plans**:
- `15-1-PLAN.md` (Wave 1): Tipe Domain Hybrid Exit, Client API & Pembaruan Backend `exit` + `sync/batch` (Opsi A, Anti-Downgrade, `OFFLINE_CLAIM`)
- `15-2-PLAN.md` (Wave 2): Backend API Klaim Offline Dispenser, Karcis Hilang + Denda, Bulk Cancel Iseng & Ringkasan Audit
- `15-3-PLAN.md` (Wave 2): Kartu Denda di Master Tarif, Filter/Badge Log Audit (`LOST_TICKET` & `DOWNGRADE`), Modal Scan QR & Modal Karcis Hilang
- `15-4-PLAN.md` (Wave 3): Upgrade Workspace Pos Keluar Hybrid (`PosWorkspacePage.tsx`, `OfflineClaimModal.tsx` & `App.tsx`)
**Verification**:
- `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus tanpa error (0 tipe `any`)
- Uji empiris D1 lokal (`wrangler`): Dispenser Opsi A (`vehicle_type_id: null`) keluar dengan `vehicle_type_id: 2` -> `COMPLETED`, `amount = 5000`, akurat di Dashboard; Anti-Downgrade tanpa alasan -> `400`, dengan alasan -> `200` + masuk `exception_audit_logs` (`DOWNGRADE`); `exit-offline-claim` `110088` -> `200` lalu sync `ENTRY` `110088` -> `skipped_already_claimed`; `lost-ticket` -> tutup 1 karcis dispenser `PARKED` tertua hari itu + tarif + denda + audit `LOST_TICKET`
- Uji visual Desktop (`1440px`), Tablet (`768px`), & Mobile Android (`390px`): bebas *horizontal overflow* dan 0 request API saat diam 60 detik

### Phase 16: Local Hardware Bridge & TCP 9100 Simulator (Dual Printer Mode: USB Thermal & LAN Thermal)
**Status**: ✅ Verified (4/4 plans executed; 20/20 must-haves verified in `.gsd/phases/16/VERIFICATION.md`)
**Depends on**: Phase 15
**Objective**: Membangun layanan lokal ringan **Local Hardware Bridge** beserta **Simulator Printer Thermal LAN (TCP Port 9100)** di folder terpisah `hardware-bridge/` untuk PC loket Windows guna menghubungkan **Arduino Nano** (Tombol Arcade `ENTRY_PRESSED` + Relay 2-Channel `OPEN_ENTRY` / `OPEN_EXIT`) dan **Printer Thermal** ke aplikasi web **NOMOR-PARKIR** (`https://nomor-parkir.pages.dev`). Mendukung cetak raw ESC/POS langsung ke Printer Thermal USB Windows (tanpa dialog print, tanpa Zadig, tanpa kompilasi C++ `node-gyp`), migrasi instan ke Printer Thermal LAN (TCP Port 9100) via `config.json` atau Panel Uji Meja tanpa ubah kode, serta Simulator Printer LAN (`127.0.0.1:9100`) untuk uji tanpa kertas dan uji fail-safe, dengan isolasi penuh dari build utama Cloudflare Pages.
**Deliverables**:
- Isolasi penuh `hardware-bridge/` (`package.json` dengan `serialport` & `ws`, `config.json` default, serta entri `hardware-bridge/node_modules/` di `.gitignore`) tanpa menyentuh kode frontend/backend utama
- Satu sumber pembentuk buffer ESC/POS (`hardware-bridge/src/escpos.js`) yang mendukung passthrough `rawEscPosBase64` maupun objek karcis lengkap (Header double-size bold, Hero 6 digit `GS ! 0x22`, QR Code `GS ( k` Model 2 modul 6 EC-M, waktu WIB, footer peringatan + denda opsional, `ESC d 4` + Auto-Cutter `GS V 66 0`)
- Router & adapter transport printer (`hardware-bridge/src/printers/index.js`, `usbWindowsTransport.js` via `winspool.drv` PowerShell C# `RawPrinterHelper` + `listWindowsPrinters()`, dan `lanTransport.js` via `net.Socket` + `printerTimeoutMs`) serta Simulator TCP Port 9100 (`hardware-bridge/src/simulator.js`) dengan parser ASCII, QR Code 6 digit, dan deteksi Auto-Cutter
- Pengelola USB Serial Arduino (`hardware-bridge/src/arduino.js`) dengan `COM3` 115200 bps, auto-detect chip VID (`0403`, `1a86`, `10c4`, `2341`), auto-reconnect anti-crash, `OPEN_ENTRY`/`OPEN_EXIT` + `drain()`, broadcast `ENTRY_PRESSED`, dan beep peringatan saat 0 klien WebSocket
- Server HTTP + WebSocket lokal (`hardware-bridge/src/bridge.js`) pada `127.0.0.1:3001` dengan CORS + Private Network Access (`Access-Control-Allow-Private-Network: true`), seluruh endpoint REST (`/`, `/api/status`, `/api/printers/usb`, `/api/config/printer`, fail-safe `/api/entry/print-and-open`, `/api/printer/test`, `/api/gate/open-entry` + `/open-entry`, `/api/gate/open-exit` + `/open-exit`), Panel Uji Meja offline dark-theme (`hardware-bridge/public/index.html`), skrip klik-ganda (`start-bridge.bat`, `start-simulator.bat`), `README.md`, dan suite uji otomatis (`npm test`)
**Plans**:
- `16-1-PLAN.md` (Wave 1): Fondasi Isolasi `hardware-bridge/`, Konfigurasi Default & Modul Tunggal ESC/POS (`src/escpos.js`)
- `16-2-PLAN.md` (Wave 2): Dual Printer Transport Adapters (`usb`, `lan`, `simulator`) & TCP 9100 Simulator (`src/simulator.js`)
- `16-3-PLAN.md` (Wave 2): Arduino Serial Manager (`src/arduino.js`) & Panel Uji Meja Offline (`public/index.html`)
- `16-4-PLAN.md` (Wave 3): HTTP + WebSocket Bridge Server (`src/bridge.js`), Skrip Windows/README & Verifikasi Uji Otomatis (`npm test`)
**Verification**:
- Root proyek utama (`npm run typecheck` dan `npm run build`) tetap lulus tanpa error dan tanpa perubahan pada kode aplikasi frontend/backend utama
- Di dalam `hardware-bridge/`, `npm install` berhasil tanpa error kompilasi native pada Windows
- `npm test` di dalam `hardware-bridge/` lulus seluruh skenario: byte ESC/POS QR Code (`0x1D, 0x28, 0x6B`) & Auto-Cutter (`0x1D, 0x56`) + `rawEscPosBase64`, pengiriman `lanTransport.js` -> `simulator.js` (`127.0.0.1:9100`) mengekstrak QR 6 digit & mendeteksi auto-cutter, skenario fail-safe simulator mati -> `POST /api/entry/print-and-open` mengembalikan HTTP `502` dan tidak mengirim `OPEN_ENTRY`, serta `GET /api/status` dan `GET /api/printers/usb` mengembalikan JSON valid

### Phase 17: Integrasi Frontend ke Local Hardware Bridge & Mode Bisnis 3 (Gerbang Otomatis Terpadu 1 PC Loket)
**Status**: ✅ Verified (5/5 plans executed; 26/26 must-haves verified in `.gsd/phases/17/VERIFICATION.md`)
**Depends on**: Phase 16
**Objective**: Menghubungkan aplikasi web **NOMOR-PARKIR** dengan layanan lokal **Local Hardware Bridge** (`http://127.0.0.1:3001` & `ws://127.0.0.1:3001`) agar mendukung pencetakan langsung USB Thermal / LAN TCP 9100 serta **Mode Bisnis 3 (`AUTO_GATE_BRIDGE` — Gerbang Otomatis Terpadu 1 PC Loket)** yang menjalankan pintu masuk otomatis di latar belakang (Tombol Arcade -> buat nomor 6 digit -> cetak karcis & barcode/QR -> buka Portal Masuk CH1 secara fail-safe) sambil layar utama tetap dipakai kasir memproses pintu keluar (scan/ketik `F2` -> pilih jenis kendaraan aktif `1`–`9` -> Sudah Dibayar -> buka Portal Keluar CH2), dengan tetap menjaga Mode 1 (`STAFF`), Mode 2 (`DISPENSER`), seluruh metode printer lama, offline-first `Dexie.js`, zero D1 polling, dan TypeScript ketat tanpa `any`.
**Deliverables**:
- Pembaruan ringan `hardware-bridge/` (`src/escpos.js`, `src/simulator.js`, `src/bridge.js`, `test/bridge.test.js`): dukungan ESC/POS Barcode 1D **Code 128** (`GS k 73`) & parameter `barcodeMode` (`'qr'` | `'code128'` | `'both'`), kompatibilitas payload camelCase/snake_case, verifikasi `POST /api/printer/print` (cetak saja / cetak ulang) & CORS + `Access-Control-Allow-Private-Network: true`
- Migrasi D1 `migrations/0009_add_manual_gate_override_audit.sql` (memperluas `exception_audit_logs` dengan `'GATE_OVERRIDE'`), `ticket_number` & `entry_time` opsional di `POST /api/parking/entry` (mendukung pola fail-safe cetak-dulu-simpan-kemudian), endpoint `POST /api/audit/gate-override`, dukungan sync offline `GATE_OVERRIDE` di `POST /api/sync/batch`, serta badge & filter `PORTAL DARURAT` di `ExceptionAuditTab.tsx`
- Service global `src/services/hardwareBridgeClient.ts` (WebSocket auto-reconnect 3 detik, live status, `ENTRY_PRESSED`, 5 fungsi async bertimeout + re-export kompatibilitas di `src/lib/hardwareBridge.ts`), dukungan ESC/POS Code 128 (`src/utils/escposBuilder.ts`) & metode printer `HARDWARE_BRIDGE` (`src/lib/printer.ts`, normalisasi mundur dari `'local_bridge'`), konfigurasi Mode 3 (`src/utils/dispenserConfig.ts`), serta `peekNextDailyTicketNumber` (`src/utils/devicePrefix.ts`)
- Pembaruan Tab **Konfigurasi Printer Thermal** (`PrinterConfigTab.tsx`: opsi ke-5 `HARDWARE_BRIDGE`, input URL Bridge, pilihan format kode pindai `qr`/`code128`/`both`, status live Bridge/Arduino/Printer, tombol Tes Bridge), Tab **Mode Dispenser & Perangkat** (`DispenserConfigTab.tsx`: opsi ke-3 `AUTO_GATE_BRIDGE`, toggle & cooldown 3 detik, Panel Diagnostik Cepat CH1/CH2/Tes Cetak), serta indikator status Bridge/Hardware real-time klikable di Top Header Bar (`AppShell.tsx`)
- Alur `ENTRY_PRESSED` fail-safe di latar belakang (wajib shift `OPEN`, in-flight lock + cooldown, cetak-dulu-baru-simpan, tanpa mencuri fokus kasir, tanpa karcis menggantung saat `502`/timeout) & pengaman `beforeunload` di `src/App.tsx`, modal audit `src/components/EmergencyGateModal.tsx`, serta upgrade `src/pages/PosWorkspacePage.tsx` untuk Mode 3 (layout 1 PC Loket berfokus pada Keluar, auto-fokus `F2`, seluruh kartu jenis kendaraan aktif `1`–`9`, tombol **Sudah Dibayar & Buka Portal Keluar [Enter]** -> CH2 otomatis + peringatan Manual Override)
**Plans**:
- `17-1-PLAN.md` (Wave 1): Dukungan Barcode 1D (Code 128), Kompatibilitas Payload & Uji Print-Only/CORS di `hardware-bridge/`
- `17-2-PLAN.md` (Wave 1): Migrasi Audit Portal Darurat (`GATE_OVERRIDE`), `ticket_number` Opsional di Entry API & Tipe Domain Ketat
- `17-3-PLAN.md` (Wave 2): Service `hardwareBridgeClient.ts`, Cetak ESC/POS Barcode 1D/QR & Utilitas Konfigurasi Mode 3
- `17-4-PLAN.md` (Wave 3): Tab Pengaturan Printer (Bridge & Barcode), Mode Dispenser & Perangkat (Mode 3 + Diagnostik), & Indikator Header Real-Time
- `17-5-PLAN.md` (Wave 4): Alur Pintu Masuk Otomatis (`ENTRY_PRESSED` Fail-Safe), Guard `beforeunload`, & Workspace Pos Keluar Mode 3 (CH2 + Override Darurat)
**Verification**:
- `npm run typecheck`, `npm run typecheck:functions`, `npm run build`, `npm run test:printer` di root proyek, serta `npm test` di `hardware-bridge/` lulus tanpa error (0 tipe `any`)
- **Uji Pengaturan**: Di Tab **Konfigurasi Printer Thermal**, opsi **Local Hardware Bridge** terhubung ke `http://127.0.0.1:3001` dan tombol **Tes Koneksi & Cetak Karcis via Bridge** mencetak struk di `58mm Series Printer` via Bridge; di Tab **Mode Dispenser & Perangkat**, opsi ke-3 **Mode Gerbang Otomatis Terpadu (1 PC Loket)** dapat dipilih, disimpan, dan tombol diagnostik CH1/CH2 berfungsi
- **Uji End-to-End Mode 3 + Fail-Safe**: Tekan tombol arcade (atau simulasi `ENTRY_PRESSED`) saat di Workspace Kasir -> karcis 6 digit & QR/Code 128 tercetak, CH1 menyala sesaat, nomor karcis muncul di **SEDANG PARKIR** tanpa mengganggu fokus kasir; ketik/scan 6 digit di `F2` -> pilih jenis kendaraan -> klik **Sudah Dibayar & Buka Portal Keluar** -> status `COMPLETED` & CH2 menyala sesaat; uji *Fail-Safe* saat simulator LAN mati -> peringatan error + suara panjang dan CH1 TIDAK terbuka tanpa karcis menggantung
