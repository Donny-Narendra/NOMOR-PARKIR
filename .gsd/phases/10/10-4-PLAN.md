---
phase: 10
plan: 4
wave: 3
gap_closure: false
---

# Plan 10.4: Halaman/Tab Log Audit Pembatalan & VIP, Export Excel & Verifikasi Empiris

## Objective
Membangun antarmuka **Log Audit Pembatalan & VIP** khusus `PENGAWAS` & `ADMIN` (terhubung dari link "Lihat Audit" pada Kartu KPI VIP di `ReportsPage.tsx`, menu navigasi/tab, dan `ShiftsPage.tsx`) lengkap dengan 3 kartu ringkasan atas, filter bar responsif, Export Excel (`.xlsx`), tabel desktop & card list mobile dengan tombol cepat "Setujui" & "Tandai Mencurigakan", lalu melakukan verifikasi empiris menyeluruh terhadap build, RBAC, index D1 (`EXPLAIN QUERY PLAN`), dan responsivitas viewport.

## Context
Load these files for context:
- `src/pages/ReportsPage.tsx`
- `src/App.tsx`
- `src/components/layout/AppShell.tsx`
- `src/utils/exportMonthBackupXlsx.ts`
- `src/lib/api.ts`

## Tasks

<task type="auto">
  <name>Buat utilitas Export Excel (.xlsx) khusus Log Audit</name>
  <files>
    src/utils/exportAuditExceptionsXlsx.ts
  </files>
  <action>
    Buat `src/utils/exportAuditExceptionsXlsx.ts` menggunakan library `xlsx` (SheetJS) yang sudah terpasang di proyek:
    1. Ekspor fungsi `exportAuditExceptionsXlsx(items: ExceptionAuditLogItem[], summary: ExceptionAuditSummary, billingMonth: string)` tanpa tipe `any`.
    2. Buat worksheet `Log Audit` dengan kolom terstruktur: Waktu, No. Karcis, Plat Nomor, Jenis Kendaraan, Jenis (`BATAL` / `VIP`), Alasan, Catatan, Petugas, Potensi Nominal (`number`), Status Review (`PENDING_REVIEW` / `APPROVED` / `FLAGGED`), Penyetuju, Waktu Review, Catatan Review.
    3. Atur auto-fit column width dan unduh file `audit-pembatalan-vip-${billingMonth}.xlsx`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `exportAuditExceptionsXlsx.ts` terkompilasi bersih tanpa `any` dan menghasilkan file `.xlsx` rapi.
  </done>
</task>

<task type="auto">
  <name>Buat UI Log Audit Pembatalan & VIP dan hubungkan dari ReportsPage & AppShell</name>
  <files>
    src/components/audit/ExceptionAuditTab.tsx
    src/pages/ReportsPage.tsx
    src/pages/ShiftsPage.tsx
    src/App.tsx
  </files>
  <action>
    1. Buat `src/components/audit/ExceptionAuditTab.tsx` (khusus `PENGAWAS` & `ADMIN`):
       - **3 Kartu Ringkasan Atas** (`grid-cols-1 sm:grid-cols-3 gap-4`):
         * Total Dibatalkan (Unit & Potensi `Rp` dengan `JetBrains Mono`, aksen Danger Red `#DC2626`)
         * Total VIP/Gratis (Unit & Potensi `Rp` dengan `JetBrains Mono`, aksen VIP Purple `#7C3AED`)
         * Menunggu Persetujuan Pengawas (`PENDING_REVIEW` count, aksen Amber)
       - **Filter Bar Responsif** (`flex-wrap`):
         * Input Bulan (`type="month"`, default bulan berjalan)
         * Filter Jenis Pengecualian (`ALL` | `CANCELLED` | `VIP`)
         * Filter Status Review (`ALL` | `PENDING_REVIEW` | `APPROVED` | `FLAGGED`)
         * Indikator filter `shift_id` jika dibuka dari Manajemen Shift (beserta tombol reset filter shift)
         * Tombol **Export Excel (.xlsx)** yang memanggil `exportAuditExceptionsXlsx`
       - **Tabel Desktop (`hidden md:block`) & Card List Mobile (`md:hidden`)**:
         * Menampilkan: Waktu, No. Karcis & Plat (`font-mono-tabular`), Jenis (badge `BATAL` `#DC2626` / `VIP` `#7C3AED`), Alasan & Catatan, Petugas, Potensi Nominal (`Rp` `font-mono-tabular`), Status & Nama Penyetuju, serta tombol cepat **"Setujui"** (`APPROVED`) & **"Tandai Mencurigakan"** (`FLAGGED`) dengan opsional input catatan review singkat.
       - **Pagination Controls** (`Sebelumnya` / `Berikutnya` dengan info halaman & total item, `limit = 20`).
    2. Integrasikan di `src/pages/ReportsPage.tsx`:
       - Tambahkan tab navigasi atas (misalnya **"Ringkasan & Laporan"** | **"Log Audit Pembatalan & VIP"**) khusus untuk `PENGAWAS` & `ADMIN` (termasuk `PENGAWAS` agar dapat mengakses Laporan/Audit dengan mudah, sementara `PETUGAS` tetap tidak melihat tab Audit).
       - Hubungkan tombol/link **"Lihat Audit"** pada Kartu KPI VIP di `ReportsPage.tsx` agar langsung berpindah ke tab **"Log Audit Pembatalan & VIP"** dengan filter `action_type = 'VIP'` (atau menampilkan semua).
    3. Hubungkan navigasi dari `ShiftsPage.tsx` via `App.tsx` agar klik **"Buka Log Audit"** pada shift tertentu langsung membuka tab Log Audit dengan `shift_id` terkait.

    AVOID: Membiarkan `PETUGAS` melihat atau mengakses tab/halaman Log Audit di UI.
    USE: Guard eksplisit `userRole === 'ADMIN' || userRole === 'PENGAWAS'`.
  </action>
  <verify>
    npm run typecheck
    npm run typecheck:functions
    npm run build
  </verify>
  <done>
    Tab/Halaman Log Audit Pembatalan & VIP terhubung dari Kartu KPI VIP (`ReportsPage.tsx`) dan `ShiftsPage.tsx`, responsif di Mobile/Tablet/Desktop, serta `typecheck` dan `build` lulus tanpa error.
  </done>
</task>

<task type="auto">
  <name>Verifikasi empiris D1 lokal, API RBAC, EXPLAIN QUERY PLAN & responsivitas</name>
  <files>
    .gsd/phases/10/VERIFICATION.md
  </files>
  <action>
    Jalankan verifikasi menyeluruh pasca semua implementasi selesai:
    1. Build & Typecheck:
       - `npm run typecheck`
       - `npm run typecheck:functions`
       - `npm run build`
    2. Uji empiris ke server lokal (`npx wrangler pages dev dist --d1 DB=nomor-parkir-db --local`) via `curl` / PowerShell `Invoke-RestMethod`:
       - `POST /api/parking/cancel` tanpa `reason_category` -> `400 Bad Request`
       - `POST /api/parking/cancel` dengan `Lainnya` dan catatan < 5 char -> `400 Bad Request`
       - `POST /api/parking/cancel` oleh `PETUGAS` pada transaksi `PARKED` -> `200 OK`, status transaksi jadi `CANCELLED`, baris baru masuk `exception_audit_logs` dengan `review_status = 'PENDING_REVIEW'` dan `normal_rate` sesuai `vehicle_types.flat_rate`
       - `POST /api/audit/exceptions/:id/review` oleh `PETUGAS` -> `403 Forbidden`
       - `POST /api/audit/exceptions/:id/review` oleh `PENGAWAS`/`ADMIN` -> `200 OK` dan menyimpan `reviewed_by`, `reviewed_by_name`, `reviewed_at`
    3. Uji `EXPLAIN QUERY PLAN` pada query `GET /api/audit/exceptions`:
       - Jalankan `npx wrangler d1 execute nomor-parkir-db --local --command "EXPLAIN QUERY PLAN SELECT * FROM exception_audit_logs WHERE billing_month = '2026-12' AND action_type = 'CANCELLED' ORDER BY created_at DESC LIMIT 20 OFFSET 0;"` dan pastikan output menggunakan `SEARCH exception_audit_logs USING INDEX idx_audit_month_type` (bukan `SCAN`).
    4. Verifikasi responsivitas tampilan Modal Pembatalan (`CancelTicketModal`) dan halaman/tab Log Audit (`ExceptionAuditTab`) di viewport Mobile (`390px`), Tablet (`768px`), dan Desktop (`1440px`) tanpa horizontal overflow.
  </action>
  <verify>
    npm run typecheck
    npm run typecheck:functions
    npm run build
    npx wrangler d1 execute nomor-parkir-db --local --command "EXPLAIN QUERY PLAN SELECT * FROM exception_audit_logs WHERE billing_month = '2026-12' AND action_type = 'CANCELLED' ORDER BY created_at DESC LIMIT 20 OFFSET 0;"
  </verify>
  <done>
    Seluruh kriteria verifikasi `/verify` lulus dengan bukti empiris: typecheck & build hijau, RBAC & validasi `400`/`403`/`200` teruji, `EXPLAIN QUERY PLAN` memakai `idx_audit_month_type`, dan UI responsif di `390px`/`768px`/`1440px`.
  </done>
</task>

## Must-Haves
- [ ] `exportAuditExceptionsXlsx.ts` mengekspor Log Audit ke `.xlsx` dengan kolom lengkap dan nominal bertipe `number`.
- [ ] `ExceptionAuditTab.tsx` menampilkan 3 kartu ringkasan, filter bar responsif, tabel desktop / card list mobile, pagination, dan aksi cepat `APPROVED` / `FLAGGED`.
- [ ] Link "Lihat Audit" pada Kartu KPI VIP di `ReportsPage.tsx` dan badge di `ShiftsPage.tsx` terhubung langsung ke Log Audit.
- [ ] Seluruh kriteria `/verify` (typecheck, build, `curl` `400`/`403`/`200`, `EXPLAIN QUERY PLAN` index `idx_audit_month_type`, responsivitas `390px`/`768px`/`1440px`) terverifikasi lulus.

## Success Criteria
- [ ] `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` exit code 0
- [ ] Uji `curl` D1 lokal dan `EXPLAIN QUERY PLAN` lulus sesuai spesifikasi
- [ ] Tidak ada horizontal overflow pada viewport `390px`, `768px`, dan `1440px`
