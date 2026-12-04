---
phase: 2
plan: 2
wave: 2
depends_on: ["2.1"]
gap_closure: false
---

# Plan 2.2: Parking Entry/Exit API (/api/parking/*)

## Objective
Mengimplementasikan API operasional pos parkir untuk pencatatan kendaraan masuk (`POST /api/parking/entry`), daftar kendaraan yang sedang parkir (`GET /api/parking/active`), dan proses kendaraan keluar & pembayaran (`POST /api/parking/exit`) yang terhubung ke `parking_transactions`, `vehicle_types`, dan `shifts` di Cloudflare D1.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/types/domain.ts`
- `functions/api/_lib/auth-middleware.ts`
- `migrations/0001_init.sql`

## Tasks

<task type="auto">
  <name>Endpoint Kendaraan Masuk & Daftar Sedang Parkir (/api/parking/entry, /api/parking/active)</name>
  <files>
    functions/api/parking/entry.ts
    functions/api/parking/active.ts
  </files>
  <action>
    Implementasikan endpoint pencatatan masuk dan pencarian kendaraan aktif di D1.

    Steps:
    1. Buat `functions/api/parking/entry.ts` (`POST /api/parking/entry`):
       - Membutuhkan user terautentikasi yang memiliki shift `OPEN` (`400` jika belum buka shift).
       - Validasi `plate_number` (non-empty, dinormalisasi uppercase) dan `vehicle_type_id` (harus ada dan `is_active = 1`).
       - Gunakan `id` UUID v4 (dari `crypto.randomUUID()` atau payload klien jika valid), buat `ticket_number` unik format `PK-XXXX`, tentukan `billing_month` (`YYYY-MM`), dan insert ke `parking_transactions` dengan `status = 'PARKED'`. Kembalikan `201` beserta detail transaksi dan nama/tarif kendaraan.
    2. Buat `functions/api/parking/active.ts` (`GET /api/parking/active`):
       - Membutuhkan autentikasi; mendukung parameter opsional `?q=` untuk filter `ticket_number` atau `plate_number` (`LIKE`).
       - Mengembalikan daftar transaksi berstatus `'PARKED'` yang di-join dengan `vehicle_types` (`vehicle_name`, `flat_rate`, `shortcut_key`), diurutkan terbaru lebih dulu.

    AVOID: Mengizinkan transaksi masuk dicatat tanpa shift `OPEN` aktif.
    USE: Prepared statements D1 dan UUID v4 untuk kolom `id`.
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    `POST /api/parking/entry` dan `GET /api/parking/active` terkompilasi bersih dan memvalidasi shift aktif serta jenis kendaraan di D1.
  </done>
</task>

<task type="auto">
  <name>Endpoint Kendaraan Keluar & Pembayaran (/api/parking/exit)</name>
  <files>
    functions/api/parking/exit.ts
  </files>
  <action>
    Implementasikan endpoint penyelesaian transaksi keluar beserta pembaruan agregat shift aktif.

    Steps:
    1. Buat `functions/api/parking/exit.ts` (`POST /api/parking/exit`):
       - Membutuhkan user terautentikasi dengan shift `OPEN` aktif (`400` jika belum buka shift).
       - Validasi `transaction_id` dan `payment_method` (`'CASH' | 'QRIS' | 'VIP'`).
       - Jika `payment_method === 'VIP'`, wajibkan `vip_reason` non-kosong (`400` jika kosong), set `amount = 0` dan `is_vip = 1`; untuk `CASH`/`QRIS`, ambil `flat_rate` dari `vehicle_types` sebagai `amount` dan `is_vip = 0`.
       - Pastikan transaksi ada (`404` jika tidak) dan berstatus `'PARKED'` (`409` jika sudah selesai/dibatalkan).
       - Update `parking_transactions` ke `status = 'COMPLETED'`, `exit_time`, `exit_shift_id`, `payment_method`, `amount`, `is_vip`, `vip_reason`, serta perbarui `expected_cash` / `expected_qris` / `vip_count` pada shift aktif.

    AVOID: Memproses pembayaran VIP tanpa `vip_reason` atau menyelesaikan tiket yang sudah `COMPLETED`.
    USE: Validasi status transaksi di D1 dan pembaruan shift atomik.
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    `POST /api/parking/exit` terkompilasi bersih, mewajibkan `vip_reason` untuk metode `VIP`, dan memperbarui status tiket serta rekap shift di D1.
  </done>
</task>

## Must-Haves
- [ ] `POST /api/parking/entry`, `GET /api/parking/active`, dan `POST /api/parking/exit` terhubung ke D1.
- [ ] Metode `VIP` menolak payload tanpa `vip_reason`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run typecheck:functions` exit code 0
