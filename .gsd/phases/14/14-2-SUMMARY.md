---
phase: 14
plan: 14-2
completed_at: 2026-12-10T15:46:48+07:00
---

# Summary: Plan 14.2 — Backend API Masuk Hybrid, Idempotent Sync & Pengaturan Denda D1

## Results
- 3 tasks completed (`1d57323`, `8b10440`, `abf7101`)
- Zero `any` types across all modified and added Cloudflare Pages Functions
- `npm run typecheck`, `npm run typecheck:functions`, `npm run build`, and local D1 integration tests (`wrangler pages dev dist` + HTTP requests) all passed

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Perbarui POST /api/parking/entry hybrid dan LEFT JOIN vehicle_types di API terkait | `1d57323` | ✅ |
| 2 | Perbarui POST /api/sync/batch untuk Dispenser Hybrid & Anti-Duplikat Klaim Offline | `8b10440` | ✅ |
| 3 | Buat endpoint GET dan PUT /api/master/settings untuk Denda Karcis Hilang | `abf7101` | ✅ |

## Deviations Applied
None — executed as planned.

## Files Changed
- `functions/api/parking/entry.ts` — Added `entry_source` (`'STAFF' | 'DISPENSER'`, default `'STAFF'`, `400` on invalid value). Kept strict `plate_number` (2–20 chars) and `vehicle_type_id` validation for `STAFF`; allowed `plate_number: null` and `vehicle_type_id: null` (Opsi A) or active integer `vehicle_type_id` (Opsi B) for `DISPENSER`; persisted `entry_source` into `parking_transactions` with 6-digit pure numeric `ticket_number`.
- `functions/api/parking/active.ts` — Switched `INNER JOIN vehicle_types` to `LEFT JOIN vehicle_types`, selected `pt.entry_source`, and applied `COALESCE(vt.flat_rate, 0) AS flat_rate`.
- `functions/api/parking/exit.ts` — Switched `INNER JOIN vehicle_types` to `LEFT JOIN vehicle_types`, selected `pt.entry_source` and `COALESCE(vt.flat_rate, pt.amount, 0) AS flat_rate`, and coalesced `existing.plate_number ?? '-'` and `existing.vehicle_name ?? 'Ditentukan di Keluar'` when writing VIP `exception_audit_logs`.
- `functions/api/parking/cancel.ts` — Switched `INNER JOIN vehicle_types` to `LEFT JOIN vehicle_types`, selected `pt.entry_source` and `COALESCE(vt.flat_rate, 0) AS flat_rate`, and normalized `'-'` / `'Ditentukan di Keluar'` fallback for `exception_audit_logs` and response `audit_log`.
- `functions/api/reports/dashboard.ts` — Switched `txStmt` from `INNER JOIN vehicle_types` to `LEFT JOIN vehicle_types`, added `pt.entry_source` and `COALESCE(vt.flat_rate, pt.amount, 0) AS flat_rate`.
- `functions/api/audit/exceptions.ts` — Expanded `isActionType` to accept `'CANCELLED' | 'VIP' | 'LOST_TICKET' | 'DOWNGRADE'` and updated the 400 validation error message.
- `functions/api/sync/batch.ts` — Switched `txCheckStmts` to `LEFT JOIN vehicle_types`, added `pt.entry_source`, added batched `DB.batch()` preload (`dispenserCheckStmts`, chunked within `D1_MAX_BIND_PARAMS` with date bounds when valid) into `completedTicketDateSet`, implemented hybrid `DISPENSER`/`STAFF` `PARKING_ENTRY` processing, returned `skipped_already_claimed` on all `200` responses, and ensured `VIP`/`CANCEL` audit logs coalesce `plate_number` (`'-'`) and `vehicle_name` (`'Ditentukan di Keluar'`).
- `functions/api/master/settings.ts` — Created `GET /api/master/settings` (`['ADMIN', 'PENGAWAS', 'PETUGAS']`, single PK lookup on `app_settings`) and `PUT /api/master/settings` (`['ADMIN']` only, validated `0..10_000_000`, true upsert `ON CONFLICT (key) DO UPDATE ... WHERE app_settings.value != excluded.value`).

## Verification
- `Select-String ... -Pattern "\bany\b"` on all 8 files: ✅ 0 matches
- `npm run typecheck:functions`: ✅ Passed (exit code 0)
- `npm run typecheck`: ✅ Passed (exit code 0)
- `npm run build`: ✅ Passed (exit code 0)
- Local D1 integration suite against `npx wrangler pages dev dist --port 8788`: ✅ Passed:
  - `GET /api/master/settings` (`PETUGAS`) -> `200 { lost_ticket_fine: 0 }`
  - `PUT /api/master/settings` (`PETUGAS`) -> `403`
  - `PUT /api/master/settings` (`ADMIN`, `{ lost_ticket_fine: 25000 }`) -> `200`, verified via `GET`, restored to `0`; negative fine -> `400`
  - `POST /api/parking/entry` (`STAFF`, `plate_number: null`) -> `400`
  - `POST /api/parking/entry` (`DISPENSER` Opsi A `plate_number: null, vehicle_type_id: null`) -> `201` with 6-digit `220001`, `flat_rate: 0`
  - `POST /api/parking/entry` (`DISPENSER` Opsi B `plate_number: '', vehicle_type_id: 1`) -> `201` with 6-digit `220002`, `vehicle_name: 'Motor'`, `flat_rate: 3000`
  - `GET /api/parking/active` -> `200`, returned both Dispenser Opsi A and Opsi B entries
  - `POST /api/parking/exit` (Dispenser Opsi A VIP) & `POST /api/parking/cancel` (Dispenser Opsi B) -> `200`
  - `GET /api/reports/dashboard` -> `200`, included completed Dispenser Opsi A transaction
  - `GET /api/audit/exceptions?action_type=LOST_TICKET` & `DOWNGRADE` -> `200`
  - `POST /api/sync/batch` -> `200`, `skipped_already_claimed` blocked re-insertion of already-completed Dispenser ticket `220001` (`syncedKeysCount: 3`, `failed: []`), verified absent from dashboard query; synthetic test rows cleaned from local D1 afterward.

## Deferred
- None within Plan 14.2 scope.
