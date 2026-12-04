# ROADMAP.md

> **Current Phase**: Phase 5 Complete (Ready for `/verify 5`)
> **Milestone**: v1.0

## Must-Haves (from SPEC)
- [x] Integrasi fidelitas penuh dari 5 layar desain Google Stitch (`projects/7557117105333144117`) + `NetworkStatusBadge.tsx` tanpa merombak tema visual.
- [x] Skema 5 tabel Cloudflare D1 (`users`, `vehicle_types`, `shifts`, `parking_transactions`, `monthly_summaries`) + index & seed awal.
- [x] Auth JWT (`jose`) dengan HttpOnly Cookie, hashing Web Crypto API (PBKDF2/SHA-256), dan RBAC Middleware (`ADMIN`, `PENGAWAS`, `PETUGAS`).
- [x] Workspace Pos Parkir (Entry/Exit, keyboard shortcut `1-4`, `Enter`, `F2`), Manajemen Shift & Rekonsiliasi, serta Cetak Printer Thermal `58mm`/`80mm`.
- [x] Dukungan Offline-First PWA (`vite-plugin-pwa` + `Dexie.js`), binding `NetworkStatusBadge.tsx` ke `useOfflineSync`, dan endpoint idempoten `POST /api/sync/batch`.
- [x] Dashboard Laporan (`monthly_summaries` + transaksi bulan berjalan), Tutup Buku Bulanan (`POST /api/reports/rollup`), Export CSV/Excel/PDF client-side, dan verifikasi build Cloudflare Pages.
- [x] Responsive UI tanpa horizontal overflow pada Mobile Android (360px–430px), Tablet (768px), dan Desktop (1440px) di seluruh 5 halaman.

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
