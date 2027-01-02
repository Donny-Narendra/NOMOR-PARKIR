---
phase: 17
plan: 2
completed_at: 2027-01-02T14:15:00Z
duration_minutes: 10
---

# Summary: Plan 17.2 — Migrasi Audit Portal Darurat (`GATE_OVERRIDE`), `ticket_number` Opsional di Entry API & Tipe Domain Ketat

## Results
- 2/2 tasks completed and atomically committed
- All Plan 17.2 verifications passed (`npm run db:migrate:local`, local D1 schema & idempotency smoke test, `npm run typecheck:functions`, zero `any` check)
- Zero regressions to Mode 1 (`STAFF`) and Mode 2 (`DISPENSER`) backend paths

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Buat migrasi D1 `0009_add_manual_gate_override_audit.sql` & perluas tipe domain ketat di `src/types/domain.ts` | `0e80d61` | ✅ |
| 2 | Dukung `ticket_number` opsional di `entry.ts`, buat endpoint `gate-override.ts`, & integrasikan `sync_queue` + `ExceptionAuditTab` | `a771146` | ✅ |

## Deviations Applied
- [Rule 2 - Missing Critical] Added strict validation for explicitly supplied invalid `ticket_number`/`entry_time` (`400`) and UUID v4 validation on `body.id` in `functions/api/audit/gate-override.ts`, plus `meta.changes === 0` PK replay read in `entry.ts` and `gate-override.ts` so retries return truthful DB state while preserving 0 extra reads on the normal insert path.
- [Rule 2 - Missing Critical] Added `pendingGateOverrideIds` in-batch dedup `Set` and preloaded `GATE_OVERRIDE` numeric `shift_id`s in `functions/api/sync/batch.ts` alongside `INSERT OR IGNORE` idempotency.

## Files Changed
- `migrations/0009_add_manual_gate_override_audit.sql` — Safe rebuild of `exception_audit_logs` (`PRAGMA defer_foreign_keys = ON;`) extending `action_type` CHECK constraint with `'GATE_OVERRIDE'`, preserving existing rows and recreating `idx_audit_month_type`, `idx_audit_shift`, and `idx_audit_month_created`.
- `src/types/domain.ts` — Added `'AUTO_GATE_BRIDGE'`, `TicketBarcodeMode`, `'HARDWARE_BRIDGE'` (replacing `'local_bridge'`), `ThermalPrinterConfig` (`bridgeUrl?`, `barcodeMode?`), 5 Mode 3 `DispenserDeviceConfig` flags, optional `ticket_number`/`entry_time` on `ParkingEntryPayload`, `'GATE_OVERRIDE'` in `ExceptionActionType`/`SyncOperationType`/`SyncQueueItem`, `gate_override_count?`, `GateChannel`, `GateOverrideReasonCategory`, `GATE_OVERRIDE_REASON_OPTIONS`, `GateOverridePayload`, `GateOverrideSyncPayload`, and `HardwareBridgePrintPayload` (0 `any`).
- `functions/api/parking/entry.ts` — Accepted optional 6-digit `ticket_number` (skipping `SELECT MAX(...)` read) and optional ISO `entry_time` (normalized via `toISOString()`), switched to `INSERT OR IGNORE` with idempotent replay lookup on `meta.changes === 0`.
- `functions/api/audit/gate-override.ts` — New `POST /api/audit/gate-override` endpoint (`ADMIN`, `PENGAWAS`, `PETUGAS`) validating `gate_channel`, `reason_category`, `reason_notes`, and optional UUID v4 `id`; resolves shift ID or latest `OPEN` shift; inserts `GATE_OVERRIDE` (`PENDING_REVIEW`, `normal_rate = 0`) idempotently via `INSERT OR IGNORE`.
- `functions/api/audit/exceptions.ts` — Allowed `'GATE_OVERRIDE'` filter on `isActionType` and added `gate_override_count` aggregate to indexed `billing_month` summary query.
- `functions/api/sync/batch.ts` — Preloaded numeric `shift_id` for `GATE_OVERRIDE` items and processed `rawItem.operation === 'GATE_OVERRIDE'` idempotently via `INSERT OR IGNORE`, mapping `shift_id` through `clientShiftIdMap` -> `validShiftIds` -> `openShiftRow?.id ?? null`.
- `src/lib/api.ts` — Added `api.audit.logGateOverride(payload)`.
- `src/components/audit/ExceptionAuditTab.tsx` — Added `'GATE_OVERRIDE'` badge (`PORTAL DARURAT`), `<option value="GATE_OVERRIDE">Buka Portal Darurat</option>`, and conditional `Portal Darurat` summary card when `(summary.gate_override_count ?? 0) > 0`.

## Verification
- `npm run db:migrate:local`: ✅ Passed (`0009_add_manual_gate_override_audit.sql`, 9 commands executed successfully)
- `npx wrangler d1 execute nomor-parkir-db --local --command "SELECT type, name, sql FROM sqlite_master WHERE tbl_name = 'exception_audit_logs';"`: ✅ Confirmed updated CHECK constraint including `'GATE_OVERRIDE'` and all 3 indexes (`idx_audit_month_type`, `idx_audit_shift`, `idx_audit_month_created`)
- Local D1 `GATE_OVERRIDE` `INSERT OR IGNORE` idempotency smoke test + cleanup: ✅ Passed (`gate_override_count: 1`, `audit_count_after: 0`)
- `npm run typecheck:functions`: ✅ Passed (exit code 0)
- `Select-String -Pattern '\bany\b'` across all 7 modified/created TS files: ✅ 0 matches
- Read-only `npm run typecheck`: Confirmed 0 errors in Plan 17.2 files; expected downstream errors noted under Deferred below.

## Deferred (Out of Plan 17.2 Scope — for Plans 17.3–17.5)
Read-only `npm run typecheck` surfaced the following downstream mismatches caused by the planned `PrinterPrintMode` (`'local_bridge'` -> `'HARDWARE_BRIDGE'`), `DispenserDeviceConfig`, `SyncOperationType`, and `ExceptionActionType` expansions:
- `src/components/settings/PrinterConfigTab.tsx` (lines 147, 163, 170, 320, 329, 330): references `'local_bridge'`
- `src/lib/printer.ts` (lines 185, 203, 211, 235, 418, 426, 775, 778): references `'local_bridge'`
- `src/pages/DispenserKioskPage.tsx` (line 509): references `'local_bridge'`
- `src/utils/dispenserConfig.ts` (lines 21, 108): missing the 5 new Mode 3 properties on `DispenserDeviceConfig`
- `src/hooks/useOfflineSync.ts` (line 48): missing `'GATE_OVERRIDE'` key in `Record<SyncOperationType, number>`
- `src/utils/exportAuditExceptionsXlsx.ts` (line 8): switch on `ExceptionActionType` lacks `'GATE_OVERRIDE'` branch (causes TS2366)
