---
phase: 4
plan: 1
wave: 1
depends_on: []
gap_closure: false
---

# Plan 4.1: Domain Types & Reports API (Dashboard Monthly Rollup)

## Objective
Menyediakan kontrak tipe laporan keuangan yang ketat dan membangun endpoint Cloudflare Pages Functions `GET /api/reports/dashboard` (gabungan agregat `monthly_summaries` + rincian `parking_transactions` bulan berjalan) serta `POST /api/reports/rollup` (Tutup Buku Bulanan) di Cloudflare D1.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `functions/api/_lib/auth-middleware.ts`
- `migrations/0001_init.sql`

## Tasks

<task type="auto">
  <name>Perluas Domain Types & API Client untuk Dashboard Laporan & Rollup</name>
  <files>
    src/types/domain.ts
    src/lib/api.ts
  </files>
  <action>
    Tambahkan interface TypeScript ketat untuk Dashboard & Laporan Keuangan serta method client `api.reports`.

    Steps:
    1. Pada `src/types/domain.ts`, tambahkan `DashboardKpis`, `MonthlyTrendItem`, `VehicleBreakdownItem`, `DashboardTransactionsPage`, `DashboardReportResponse`, `RollupPayload`, dan `RollupResponse`.
    2. Pada `src/lib/api.ts`, tambahkan `api.reports.dashboard(params?)` dan `api.reports.rollup(payload)`.

    AVOID: Menggunakan tipe `any` pada response laporan atau filter query.
    USE: Interface terketik ketat selaras dengan skema `monthly_summaries` dan `parking_transactions`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `npm run typecheck` exit code 0 dan kontrak API laporan siap dipakai frontend maupun backend.
  </done>
</task>

<task type="auto">
  <name>Cloudflare Pages Functions: GET /api/reports/dashboard & POST /api/reports/rollup</name>
  <files>
    functions/api/reports/dashboard.ts
    functions/api/reports/rollup.ts
  </files>
  <action>
    Implementasikan endpoint dashboard rollup dan tutup buku bulanan dengan proteksi RBAC.

    Steps:
    1. Buat `functions/api/reports/dashboard.ts` (`GET /api/reports/dashboard`, role `ADMIN` & `PENGAWAS`):
       - Hitung `currentMonth` (`YYYY-MM`) dari parameter `?month=` atau tanggal saat ini.
       - Ambil agregat bulan sebelumnya dari `monthly_summaries` (`billing_month < currentMonth`) dan gabungkan dengan transaksi `COMPLETED` bulan berjalan di `parking_transactions` untuk menghasilkan 4 KPI (`cumulativeRevenue`, `currentMonthRevenue`, `currentMonthCash`, `currentMonthQris`, `currentMonthVehicles`, `currentMonthVipCount`), `monthlyTrend` (tren bulanan gabungan), dan `vehicleBreakdown` (rincian per jenis kendaraan bulan berjalan).
       - Sediakan tabel `transactions` bulan berjalan dengan filter `?q=`, `?vehicle_type_id=`, `?payment_method=`, serta pagination `?page=` & `?pageSize=20`.
    2. Buat `functions/api/reports/rollup.ts` (`POST /api/reports/rollup`, khusus `ADMIN`):
       - Validasi `billing_month` (`YYYY-MM`), agregasikan transaksi `COMPLETED` per `vehicle_type_id` pada bulan tersebut, lalu upsert ke `monthly_summaries` (`ON CONFLICT(billing_month, vehicle_type_id) DO UPDATE`).

    AVOID: Mengizinkan `PETUGAS` mengakses endpoint laporan atau menggandakan baris `monthly_summaries`.
    USE: `ON CONFLICT(billing_month, vehicle_type_id) DO UPDATE` agar tutup buku bulanan aman diulang (idempoten).
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    `npm run typecheck:functions` exit code 0 dan kedua endpoint laporan terhubung ke `monthly_summaries` serta `parking_transactions` di D1.
  </done>
</task>

## Must-Haves
- [ ] `GET /api/reports/dashboard` menggabungkan `monthly_summaries` dan transaksi bulan berjalan dengan filter & pagination.
- [ ] `POST /api/reports/rollup` mengagregasi dan menyimpan rekap bulanan ke `monthly_summaries` secara aman.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run typecheck` dan `npm run typecheck:functions` exit code 0
