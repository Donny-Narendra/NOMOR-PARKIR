# SPEC.md — Project Specification

> **Status**: `FINALIZED`

## Vision
**NOMOR-PARKIR** adalah sistem manajemen parkir tempat wisata berbasis web desktop (*desktop-first*, *offline-ready* PWA) yang dirancang untuk kecepatan operasional petugas pos parkir di kondisi pencahayaan luar ruangan (*high-contrast*). Aplikasi memadukan antarmuka **Google Stitch** yang bersih dan konsisten dengan backend serverless **Cloudflare Pages Functions + D1 (SQLite)** serta antrean sinkronisasi lokal **IndexedDB (`Dexie.js`)** agar pos parkir tetap beroperasi penuh meski koneksi internet lokasi wisata tidak stabil.

## Goals
1. **Kecepatan Operasional Pos Parkir**: Input kendaraan masuk/keluar berbasis keyboard shortcut (`1-4` pilih tarif kendaraan, `Enter` cetak karcis masuk, `F2` fokus pencarian keluar) dan cetak karcis thermal `58mm`/`80mm`.
2. **Ketahanan Offline (Offline-First)**: Seluruh transaksi parkir saat offline tersimpan aman di `IndexedDB` (`Dexie.js`) dengan indikator real-time `NetworkStatusBadge.tsx` dan sinkronisasi batch idempoten ke Cloudflare D1 saat online.
3. **Kontrol Kas & Audit Shift**: Rekonsiliasi uang tunai fisik vs sistem pada akhir shift petugas, verifikasi pengawas, dan pencatatan alasan wajib untuk karcis `Gratis / VIP`.
4. **Pelaporan Keuangan Terukur**: Dashboard laporan yang menggabungkan agregat `monthly_summaries` bulan sebelumnya dan transaksi `parking_transactions` bulan berjalan, fitur Tutup Buku Bulanan (*Monthly Rollup*), serta export CSV, Excel, dan PDF di sisi klien.

## Non-Goals (Out of Scope for v1.0)
- Pengenalan plat nomor otomatis berbasis kamera/OCR (*ANPR*).
- Integrasi payment gateway QRIS dinamis atau webhook pembayaran otomatis (hanya pencatatan **QRIS Statis**).
- Integrasi hardware palang parkir (*barrier gate* GPIO/PLC).
- Antarmuka operator berbasis *mobile-first* (target utama layar desktop pos parkir `1280x800` / `1440x900`).

## Users & Roles (RBAC)
1. **`PETUGAS`**: Login ke sistem, mengoperasikan Workspace Pos Parkir (Kendaraan Masuk/Keluar, cetak karcis thermal), membuka dan menutup shift milik sendiri beserta input kas fisik.
2. **`PENGAWAS`**: Memiliki akses petugas ditambah hak verifikasi shift (`CLOSED` -> `VERIFIED`), memantau riwayat selisih kas, audit karcis `Gratis / VIP`, dan melihat Dashboard Laporan.
3. **`ADMIN`**: Akses penuh seluruh sistem, termasuk CRUD Master Tarif Kendaraan (`vehicle_types`), CRUD Manajemen Pengguna (`users`), eksekusi Tutup Buku Bulanan (*Monthly Rollup*), serta konfigurasi sistem.

---

## Acuan Wajib: Google Stitch sebagai Source of Truth UI/UX
- **Aturan Wajib**: Jangan merombak desain dari nol atau mengubah tema visual. Pertahankan layout, nama field, kolom tabel, badge, dan komponen (termasuk [NetworkStatusBadge.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/components/NetworkStatusBadge.tsx)) persis seperti desain Google Stitch.
- **Stitch Project**: `NOMOR-PARKIR - Sistem Parkir Tempat Wisata` (`projects/7557117105333144117`)
- **Design System**: `NOMOR-PARKIR Design System` (`assets/7811041115616443167`)
  - **Gaya Visual**: *Clean Minimalist Utility*, Light Mode *high-contrast* untuk layar PC pos parkir yang terkena cahaya matahari.
  - **Palet Warna**:
    - Background utama: `#F8FAFC` (Slate 50)
    - Surface / Card: `#FFFFFF` dengan border halus `#E2E8F0`
    - Teks utama: `#0F172A` (Slate 900), Teks sekunder: `#475569` (Slate 600)
    - Primary Blue: `#2563EB`
    - Success / Online / Lunas: `#16A34A`
    - Warning / Offline / Sync: `#D97706`
    - Danger / Selisih: `#DC2626`
    - VIP / Gratis: `#7C3AED`
  - **Tipografi**: `Plus Jakarta Sans` (heading), `Inter` (body/UI), `JetBrains Mono` (`tabular-nums`) khusus Plat Nomor, Nomor Karcis, dan Nominal Rupiah.
  - **Ergonomi & Bahasa**: Desktop-first (`1280x800` / `1440x900`), tombol dan input `min-height: 44px–48px`, Bahasa Indonesia sepenuhnya.

### Daftar Screen Stitch Terdaftar
| No | Layar | Stitch Screen ID | HTML File Resource |
|----|-------|------------------|--------------------|
| 1 | Halaman Login | `projects/7557117105333144117/screens/f4a95c803b074f9fb8c676ae968763d7` | `projects/7557117105333144117/files/9758d18a31aa4683bd26bc3b7294b3fa` |
| 2 | Workspace Pos Parkir | `projects/7557117105333144117/screens/1d11d05565a44523bd3cb40f6c92870b` | `projects/7557117105333144117/files/55829f55f47f4ae68a8bc62916b65395` |
| 3 | Manajemen Shift & Rekonsiliasi | `projects/7557117105333144117/screens/648e6597bb3c43c397c5fa7c40efc73c` | `projects/7557117105333144117/files/dbf23df50fb349a4958fdd01b43103a7` |
| 4 | Dashboard & Laporan Keuangan | `projects/7557117105333144117/screens/63b4e6de765548ed8c304e245be3abc4` | `projects/7557117105333144117/files/25de2deb6c394c929ed7951f508decaf` |
| 5 | Pengaturan Sistem | `projects/7557117105333144117/screens/da72282a1a304188926cb840caabab53` | `projects/7557117105333144117/files/1e1a01ab2a6c48bca538605c613880b6` |

---

## Pemetaan Layar Stitch -> CRUD API & Database Cloudflare D1
1. **Halaman Login**:
   - Endpoint: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
   - Tabel D1: `users`
2. **Workspace Pos Parkir (Split View)**:
   - *Panel Kiri (Kendaraan Masuk / Entry)*: `POST /api/parking/entry` (input `plate_number`, pilih jenis kendaraan via shortcut `1-4` dari `vehicle_types`) -> insert `parking_transactions` (`status = 'PARKED'`).
   - *Panel Kanan (Kendaraan Keluar & Pembayaran / Exit)*: `GET /api/parking/active` & `POST /api/parking/exit` (pilih metode `CASH` / `QRIS` / `VIP` + `vip_reason` wajib untuk VIP) -> update `parking_transactions` (`status = 'COMPLETED'`, `exit_time`, `exit_shift_id`, `payment_method`, `amount`, `is_vip`, `vip_reason`).
   - *Top Header Bar*: Binding [NetworkStatusBadge.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/components/NetworkStatusBadge.tsx) ke `IndexedDB` (`sync_queue` via `Dexie.js`) + sinkronisasi batch ke `POST /api/sync/batch`.
3. **Halaman Manajemen Shift & Rekonsiliasi**:
   - Endpoint: `POST /api/shifts/open`, `POST /api/shifts/:id/close`, `POST /api/shifts/:id/verify`, `GET /api/shifts`
   - Tabel D1: `shifts`
4. **Dashboard Admin & Laporan Keuangan (Monthly Rollup)**:
   - Endpoint: `GET /api/reports/dashboard` (gabungan agregat `monthly_summaries` + rincian `parking_transactions` bulan berjalan) & `POST /api/reports/rollup` (Tutup Buku Bulanan)
   - Tabel D1: `monthly_summaries` & `parking_transactions`
5. **Halaman Pengaturan Sistem (3 Tab)**:
   - *Tab Master Tarif Kendaraan*: `GET /api/master/vehicles`, `POST /api/master/vehicles`, `PUT /api/master/vehicles/:id` -> tabel `vehicle_types`.
   - *Tab Manajemen Pengguna*: `GET /api/users`, `POST /api/users`, `PUT /api/users/:id` -> tabel `users`.
   - *Tab Konfigurasi Printer Thermal*: Preferensi lokal (`localStorage` / `IndexedDB`) untuk mode cetak (`WebUSB / WebSerial` vs `Browser Print Kiosk`), lebar kertas (`58mm` / `80mm`), nama tempat wisata, dan pesan footer karcis.

---

## Skema Database Cloudflare D1 (SQLite)

### 1. `users`
- `id` (INTEGER PRIMARY KEY AUTOINCREMENT / TEXT UUID)
- `username` (TEXT UNIQUE NOT NULL)
- `password_hash` (TEXT NOT NULL — PBKDF2/SHA-256 via Web Crypto API)
- `full_name` (TEXT NOT NULL)
- `role` (TEXT NOT NULL CHECK(`role` IN ('ADMIN', 'PENGAWAS', 'PETUGAS')))
- `is_active` (INTEGER NOT NULL DEFAULT 1)
- `created_at` (TEXT NOT NULL)

### 2. `vehicle_types`
- `id` (INTEGER PRIMARY KEY AUTOINCREMENT)
- `name` (TEXT NOT NULL)
- `flat_rate` (INTEGER NOT NULL)
- `shortcut_key` (TEXT NOT NULL)
- `is_active` (INTEGER NOT NULL DEFAULT 1)
- **Seed Awal**:
  1. `Motor` — `3000` — shortcut `1`
  2. `Mobil Pribadi` — `5000` — shortcut `2`
  3. `Elf/Hiace` — `15000` — shortcut `3`
  4. `Bus Pariwisata` — `25000` — shortcut `4`

### 3. `shifts`
- `id` (INTEGER PRIMARY KEY AUTOINCREMENT / TEXT UUID)
- `user_id` (INTEGER/TEXT NOT NULL REFERENCES `users(id)`)
- `opened_at` (TEXT NOT NULL)
- `closed_at` (TEXT)
- `opening_cash` (INTEGER NOT NULL DEFAULT 0)
- `expected_cash` (INTEGER NOT NULL DEFAULT 0)
- `actual_cash` (INTEGER)
- `expected_qris` (INTEGER NOT NULL DEFAULT 0)
- `vip_count` (INTEGER NOT NULL DEFAULT 0)
- `status` (TEXT NOT NULL CHECK(`status` IN ('OPEN', 'CLOSED', 'VERIFIED')))
- `verified_by` (INTEGER/TEXT REFERENCES `users(id)`)
- `notes` (TEXT)

### 4. `parking_transactions`
- `id` (TEXT PRIMARY KEY — UUID v4 untuk idempotensi offline sync)
- `ticket_number` (TEXT NOT NULL)
- `plate_number` (TEXT NOT NULL)
- `vehicle_type_id` (INTEGER NOT NULL REFERENCES `vehicle_types(id)`)
- `entry_time` (TEXT NOT NULL)
- `exit_time` (TEXT)
- `entry_shift_id` (INTEGER/TEXT NOT NULL REFERENCES `shifts(id)`)
- `exit_shift_id` (INTEGER/TEXT REFERENCES `shifts(id)`)
- `status` (TEXT NOT NULL CHECK(`status` IN ('PARKED', 'COMPLETED', 'CANCELLED')))
- `payment_method` (TEXT CHECK(`payment_method` IN ('CASH', 'QRIS', 'VIP')))
- `amount` (INTEGER NOT NULL DEFAULT 0)
- `is_vip` (INTEGER NOT NULL DEFAULT 0)
- `vip_reason` (TEXT)
- `billing_month` (TEXT NOT NULL — format `YYYY-MM`)
- `created_at` (TEXT NOT NULL)
- **Indexes**:
  - `idx_parking_transactions_status` (`status`)
  - `idx_parking_transactions_billing_month` (`billing_month`)
  - `idx_parking_transactions_ticket_number` (`ticket_number`)
  - `idx_parking_transactions_plate_number` (`plate_number`)

### 5. `monthly_summaries`
- `id` (INTEGER PRIMARY KEY AUTOINCREMENT)
- `billing_month` (TEXT NOT NULL — format `YYYY-MM`)
- `vehicle_type_id` (INTEGER NOT NULL REFERENCES `vehicle_types(id)`)
- `total_vehicles` (INTEGER NOT NULL DEFAULT 0)
- `total_cash_count` (INTEGER NOT NULL DEFAULT 0)
- `total_cash_amount` (INTEGER NOT NULL DEFAULT 0)
- `total_qris_count` (INTEGER NOT NULL DEFAULT 0)
- `total_qris_amount` (INTEGER NOT NULL DEFAULT 0)
- `total_vip_count` (INTEGER NOT NULL DEFAULT 0)
- `closed_at` (TEXT NOT NULL)
- **Constraint**: `UNIQUE(billing_month, vehicle_type_id)`

---

## Technical Constraints
- **TypeScript Strict Mode**: Seluruh kode frontend dan Cloudflare Pages Functions (`/functions/api/`) wajib TypeScript ketat tanpa `any`.
- **Authentication & Security**: JWT menggunakan `jose` disimpan di HttpOnly Cookie; hashing password menggunakan Web Crypto API (`PBKDF2` / `SHA-256`) agar kompatibel penuh dengan Cloudflare Workers runtime.
- **Database Runtime**: Cloudflare D1 dijalankan lokal via `wrangler` dan dideploy ke Cloudflare Pages.
- **Offline Sync Integrity**: `parking_transactions.id` menggunakan UUID v4 dari sisi klien saat offline agar `/api/sync/batch` bersifat idempoten.

## Success Criteria
- [ ] Seluruh 5 layar Google Stitch terimplementasi fidelitas tinggi dalam React + TypeScript + Tailwind tanpa mengubah desain dasar.
- [ ] Migrasi SQL D1 dan seed awal (`users`, `vehicle_types`) berjalan mulus di `wrangler` lokal.
- [ ] Auth JWT (`jose`) + HttpOnly Cookie + RBAC (`ADMIN`, `PENGAWAS`, `PETUGAS`) melindungi seluruh endpoint API.
- [ ] Flow entry/exit pos parkir, keyboard shortcuts (`1-4`, `Enter`, `F2`), serta cetak thermal `58mm`/`80mm` berfungsi.
- [ ] Mode offline PWA (`vite-plugin-pwa` + `Dexie.js`) mencatat transaksi ke `IndexedDB`, memperbarui `NetworkStatusBadge.tsx`, dan melakukan batch sync idempoten via `/api/sync/batch`.
- [ ] Dashboard laporan menampilkan gabungan `monthly_summaries` + bulan berjalan, mendukung Tutup Buku Bulanan dan Export CSV/Excel/PDF, serta lulus build produksi Cloudflare Pages (`tsc --noEmit` & `vite build`).
