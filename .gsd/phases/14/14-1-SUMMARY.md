---
phase: 14
plan: 14-1
completed_at: 2026-12-10T15:46:00+07:00
---

# Summary: Plan 14.1 — Migrasi Database D1 Hybrid Dispenser, Tipe Domain Ketat & Null-Safety Frontend

## Results
- 3 tasks completed (`6516c79`, `06159f4`, `28f62a7`)
- Local D1 migration `0008_hybrid_dispenser_support.sql` applied and verified without `--remote`
- Strict TypeScript (`0` `any`), `npm run typecheck`, `npm run typecheck:functions`, `npm run build`, and `npm run test:printer` (8/8) all passed

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Buat dan terapkan migrasi D1 `0008_hybrid_dispenser_support.sql` | `6516c79` | ✅ |
| 2 | Perbarui tipe domain TypeScript ketat dan method API settings | `06159f4` | ✅ |
| 3 | Pastikan null-safety `plate_number` dan `vehicle_name` di consumer UI/export | `28f62a7` | ✅ |

## Deviations Applied
- `[Rule 3 - Blocking]` Updating `ParkingTransaction` and `ParkingEntrySyncPayload` to nullable `plate_number` / `vehicle_name` / `vehicle_type_id` in Task 2 surfaced 4 TypeScript compilation errors under `npm run typecheck:functions` in `functions/api/parking/cancel.ts` (`existing.plate_number` & `existing.vehicle_name` assigned to `ExceptionAuditLogItem`) and `functions/api/sync/batch.ts` (`payload.vehicle_type_id` passed to `Map.get` and `payload.plate_number.trim()`). Added minimal null-coalescing and type-narrowing guards (`?? '—'`, `?? 'Ditentukan di Keluar'`, `!== null`, `typeof ... === 'string'`) in Task 3 so `npm run typecheck:functions` exits `0` as required by `must_haves`, while leaving full hybrid backend behavior to Plan 14.2.
- `src/utils/exportMonthBackupXlsx.ts` also required `?? '-'` / `?? 'Ditentukan di Keluar'` coalescing (anticipated in Task 3 step 5) due to `ExportMonthTransactionRow` becoming nullable.

## Files Changed
- `migrations/0008_hybrid_dispenser_support.sql` — Safe rebuild of `parking_transactions` (adding `entry_source` default `'STAFF'`, making `plate_number` & `vehicle_type_id` nullable, preserving all 19 existing columns & 16 local rows, recreating 6 optimized indexes + `idx_pt_entry_source`), creating `app_settings` with `lost_ticket_fine = '0'`, and safe rebuild of `exception_audit_logs` extending `action_type` CHECK to `('CANCELLED', 'VIP', 'LOST_TICKET', 'DOWNGRADE')` with 3 active indexes preserved.
- `src/types/domain.ts` — Added `EntrySource`, `DeviceOperationalMode`, `DispenserLaneMode`, `DispenserDeviceConfig`, `AppSettingsResponse`, `UpdateAppSettingsPayload`; updated `ParkingTransaction`, `ParkingEntryPayload`, `ParkingEntrySyncPayload`, `SyncBatchResponse` (`skipped_already_claimed`), `ExceptionActionType`, and `ExportMonthTransactionRow`.
- `src/lib/api.ts` — Added `api.settings.get()` and `api.settings.update()` targeting `/api/master/settings`.
- `src/pages/PosWorkspacePage.tsx` — Added null-safe search `(tx.plate_number ?? '')`, print/toast fallbacks, `'Tanpa Plat'` + `'Dispenser'` badge (`tx.entry_source === 'DISPENSER'`), and `'Ditentukan di Keluar'` fallback in Mobile Card List, Desktop Table, and Exit Payment panel.
- `src/pages/ReportsPage.tsx` — Added `tx.plate_number || '—'` and `tx.vehicle_name || 'Ditentukan di Keluar'` fallbacks in Mobile Card List and Desktop Table.
- `src/components/CancelTicketModal.tsx` — Added `transaction.plate_number || '—'` and `transaction.vehicle_name || 'Ditentukan di Keluar'` fallbacks.
- `src/lib/exportReport.ts` — Added `?? '-'` and `?? 'Ditentukan di Keluar'` coalescing across CSV, Excel HTML, and PDF Print exporters.
- `src/utils/exportMonthBackupXlsx.ts` — Added `?? '-'` and `?? 'Ditentukan di Keluar'` coalescing in `buildMonthBackupWorkbook`.
- `functions/api/parking/cancel.ts` — Null-coalescing guards for `existing.plate_number` and `existing.vehicle_name` into `exception_audit_logs` / `auditLog`.
- `functions/api/sync/batch.ts` — Type-narrowing guards for nullable `payload.vehicle_type_id` and `payload.plate_number`.

## Verification
- `npx wrangler d1 migrations apply nomor-parkir-db --local`: ✅ Applied `0008_hybrid_dispenser_support.sql` (22 commands executed)
- `PRAGMA table_info(parking_transactions)`: ✅ 20 columns; `plate_number` (`notnull=0`), `vehicle_type_id` (`notnull=0`), `entry_source` (`notnull=1`, default `'STAFF'`)
- `sqlite_master` indexes & DDL checks: ✅ All 7 `parking_transactions` indexes (including `idx_pt_entry_source`), all 3 `exception_audit_logs` indexes, `action_type IN ('CANCELLED', 'VIP', 'LOST_TICKET', 'DOWNGRADE')`, `app_settings` (`lost_ticket_fine='0'`), 16/16 `parking_transactions` rows and 1/1 `exception_audit_logs` row preserved
- `Select-String ... -Pattern "\bany\b"`: ✅ 0 matches across all modified TypeScript files
- `npm run typecheck`: ✅ Passed (exit code 0)
- `npm run typecheck:functions`: ✅ Passed (exit code 0)
- `npm run build`: ✅ Passed (exit code 0)
- `npm run test:printer`: ✅ 8/8 tests passed

## Deferred
- Full hybrid backend API endpoints (`entry.ts`, `active.ts`, `exit.ts`, `cancel.ts` LOST_TICKET/DOWNGRADE audit, `sync/batch.ts` `skipped_already_claimed`, `GET/PUT /api/master/settings`) remain in Plan 14.2 (`14-2-PLAN.md`).
