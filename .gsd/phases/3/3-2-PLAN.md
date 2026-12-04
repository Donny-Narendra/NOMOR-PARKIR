---
phase: 3
plan: 2
wave: 2
depends_on: ["3.1"]
gap_closure: false
---

# Plan 3.2: Endpoint Idempotent Batch Sync (POST /api/sync/batch)

## Objective
Membangun endpoint Cloudflare Pages Function `POST /api/sync/batch` yang memproses antrean transaksi offline (`PARKING_ENTRY` dan `PARKING_EXIT`) dari `Dexie.js` secara idempoten ke Cloudflare D1 sehingga pengiriman ulang tidak pernah menimbulkan duplikasi data.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `functions/api/shifts/index.ts`
- `migrations/0001_init.sql`

## Tasks

<task type="auto">
  <name>Implementasi Cloudflare Pages Function POST /api/sync/batch & API Client</name>
  <files>
    functions/api/sync/batch.ts
    src/lib/api.ts
  </files>
  <action>
    Implementasikan endpoint batch sync idempoten di D1 dan tambahkan method `api.sync.batch()` di frontend.

    Steps:
    1. Buat `functions/api/sync/batch.ts` (`POST /api/sync/batch`):
       - Membutuhkan user terautentikasi (`requireRoles` semua role).
       - Proses berurutan setiap item dalam `items`:
         * `PARKING_ENTRY`: cek apakah `parking_transactions.id` (UUID v4) sudah ada di D1; jika sudah ada, anggap sukses idempoten (masukkan `idempotencyKey` ke `syncedKeys`); jika belum ada, validasi `vehicle_types` dan insert ke `parking_transactions` dengan `entry_shift_id` (shift aktif user atau shift pada payload jika valid).
         * `PARKING_EXIT`: cek transaksi di D1; jika sudah berstatus `'COMPLETED'`, anggap sukses idempoten; jika berstatus `'PARKED'`, validasi `payment_method` & wajib `vip_reason` untuk `VIP`, lalu update ke `'COMPLETED'`.
       - Hitung ulang total kas/QRIS/VIP pada shift aktif menggunakan `computeLiveShiftTotals` dan simpan ke tabel `shifts`.
       - Kembalikan `{ syncedKeys, failed, activeShift }`.
    2. Tambahkan `api.sync.batch(payload)` pada `src/lib/api.ts`.

    AVOID: Menggagalkan seluruh batch jika satu item sudah pernah tersinkronisasi sebelumnya.
    USE: Pengecekan UUID v4 idempoten dan error per-item pada array `failed` jika ada item yang memang tidak valid.
  </action>
  <verify>
    npm run typecheck:functions; npm run typecheck
  </verify>
  <done>
    `POST /api/sync/batch` dan `api.sync.batch` terkompilasi bersih tanpa `any` dan menjamin idempotensi untuk retry sync offline.
  </done>
</task>

## Must-Haves
- [ ] `POST /api/sync/batch` memproses `PARKING_ENTRY` dan `PARKING_EXIT` secara idempoten berdasarkan UUID v4.
- [ ] Agregat `shifts` (`expected_cash`, `expected_qris`, `vip_count`) diperbarui setelah batch sync.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run typecheck:functions` dan `npm run typecheck` exit code 0
