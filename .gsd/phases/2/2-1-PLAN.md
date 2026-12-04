---
phase: 2
plan: 1
wave: 1
depends_on: []
gap_closure: false
---

# Plan 2.1: Domain Types & Shift Management API (/api/shifts/*)

## Objective
Menyediakan kontrak tipe TypeScript ketat untuk Shift, Transaksi Parkir, dan Printer Thermal, serta membangun endpoint Cloudflare Pages Functions (`/api/shifts`, `/api/shifts/open`, `/api/shifts/:id/close`, `/api/shifts/:id/verify`) yang terhubung ke tabel `shifts` dan `parking_transactions` di Cloudflare D1.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `functions/api/_lib/auth-middleware.ts`
- `migrations/0001_init.sql`

## Tasks

<task type="auto">
  <name>Perluas Domain Types & API Client untuk Shift, Parkir & Printer</name>
  <files>
    src/types/domain.ts
    src/lib/api.ts
  </files>
  <action>
    Tambahkan seluruh tipe domain dan method API client yang dibutuhkan oleh Manajemen Shift, Workspace Pos Parkir, dan Konfigurasi Printer Thermal tanpa `any`.

    Steps:
    1. Pada `src/types/domain.ts`, tambahkan tipe: `ShiftStatus` (`'OPEN' | 'CLOSED' | 'VERIFIED'`), `ShiftRecord`, `OpenShiftPayload`, `CloseShiftPayload`, `ParkingStatus` (`'PARKED' | 'COMPLETED' | 'CANCELLED'`), `PaymentMethod` (`'CASH' | 'QRIS' | 'VIP'`), `ParkingTransaction`, `ParkingEntryPayload`, `ParkingExitPayload`, `PrinterPrintMode` (`'webusb_serial' | 'browser_kiosk'`), `PrinterPaperWidth` (`'58mm' | '80mm'`), dan `ThermalPrinterConfig`.
    2. Pada `src/lib/api.ts`, tambahkan namespace `api.shifts` (`list`, `open`, `close`, `verify`) dan `api.parking` (`entry`, `active`, `exit`).

    AVOID: Menggunakan `any` atau membiarkan field opsional tanpa validasi tipe.
    USE: Strict TypeScript interfaces yang selaras persis dengan kolom D1 di `0001_init.sql`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `npm run typecheck` lulus dengan exit code 0 dan seluruh tipe serta API client untuk Phase 2 tersedia.
  </done>
</task>

<task type="auto">
  <name>Cloudflare Pages Functions: Manajemen Shift (/api/shifts/*)</name>
  <files>
    functions/api/shifts/index.ts
    functions/api/shifts/open.ts
    functions/api/shifts/[id]/close.ts
    functions/api/shifts/[id]/verify.ts
  </files>
  <action>
    Implementasikan seluruh endpoint manajemen shift dan rekonsiliasi kas di Cloudflare D1.

    Steps:
    1. Buat `functions/api/shifts/index.ts` (`GET /api/shifts`): membutuhkan login; mendukung filter opsional `?date=YYYY-MM-DD` dan `?status=OPEN|CLOSED|VERIFIED`; mengembalikan `{ activeShift, shifts }` yang di-join dengan `users` (`user_full_name`, `verified_by_name`).
    2. Buat `functions/api/shifts/open.ts` (`POST /api/shifts/open`): mencegah 1 user memiliki lebih dari satu shift `OPEN` (`409 Conflict`); validasi `opening_cash >= 0`; insert shift baru status `OPEN`.
    3. Buat `functions/api/shifts/[id]/close.ts` (`POST /api/shifts/:id/close`): hanya pemilik shift atau `ADMIN`; wajib berstatus `OPEN`; hitung `expected_cash` (`opening_cash` + total `CASH` COMPLETED), `expected_qris` (total `QRIS` COMPLETED), dan `vip_count` dari `parking_transactions`; simpan `actual_cash`, `notes`, `closed_at`, ubah status ke `CLOSED`.
    4. Buat `functions/api/shifts/[id]/verify.ts` (`POST /api/shifts/:id/verify`): khusus `PENGAWAS` atau `ADMIN` (`403` untuk `PETUGAS`); wajib berstatus `CLOSED`; update status ke `VERIFIED` dan `verified_by`.

    AVOID: Mempercayai angka `expected_cash` dari klien saat tutup shift.
    USE: Perhitungan agregat langsung dari tabel `parking_transactions` di D1 dan prepared statements.
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    `npm run typecheck:functions` exit code 0 dan keempat endpoint shift menegakkan RBAC serta perhitungan rekonsiliasi D1.
  </done>
</task>

## Must-Haves
- [ ] Seluruh tipe Shift, ParkingTransaction, dan ThermalPrinterConfig tersedia tanpa `any`.
- [ ] Endpoint `/api/shifts`, `/api/shifts/open`, `/api/shifts/:id/close`, `/api/shifts/:id/verify` terhubung ke D1 dan menegakkan RBAC.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run typecheck` dan `npm run typecheck:functions` lulus tanpa error
