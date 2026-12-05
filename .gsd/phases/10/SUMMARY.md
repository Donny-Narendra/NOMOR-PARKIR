# Phase 10 Summary: Log Audit Pembatalan (CANCELLED) & Karcis Gratis/VIP

## Status
✅ **Complete** (Verified empirically against local D1 & production build)

## What Was Built
1. **Database D1 & Offline Queue (`10-1-PLAN.md`)**
   - `migrations/0005_add_exception_audit_logs.sql` (applied to local `nomor-parkir-db`):
     - Added `cancel_reason`, `cancelled_by` (`INTEGER REFERENCES users(id)`), `cancelled_at` to `parking_transactions`.
     - Created permanent table `exception_audit_logs` (with `UNIQUE(transaction_id)`) + 3 indexes: `idx_audit_month_type`, `idx_audit_review_status`, `idx_audit_shift`.
   - Strict TypeScript types (0 `any`) in `src/types/domain.ts`, `src/hooks/useOfflineSync.ts` (`CANCEL` priority & sync queue), and `src/lib/api.ts` (`api.parking.cancel`, `api.audit.listExceptions`, `api.audit.reviewException`).

2. **Backend API & RBAC (`10-2-PLAN.md`)**
   - `functions/api/parking/cancel.ts`: validates mandatory reason (`Lainnya` >= 5 chars), enforces RBAC (`PETUGAS` `PARKED` -> `PENDING_REVIEW`; `PENGAWAS`/`ADMIN` `PARKED` or `COMPLETED` -> `APPROVED`), executes atomic `env.DB.batch([...])`.
   - `functions/api/parking/exit.ts` & `functions/api/sync/batch.ts`: auto-logs `VIP` exits to `exception_audit_logs` via `INSERT OR IGNORE`, and supports idempotent offline `CANCEL` in `/api/sync/batch`.
   - `functions/api/audit/exceptions.ts` & `functions/api/audit/exceptions/[id]/review.ts`: `PENGAWAS`/`ADMIN` only (`403` for `PETUGAS`), indexed by `billing_month` + pagination `LIMIT`/`OFFSET` (default 20, max 50).
   - `functions/api/shifts/index.ts`: returns `cancelled_count` and `pending_review_count` per shift.

3. **Frontend UI (`10-3-PLAN.md` & `10-4-PLAN.md`)**
   - `src/components/CancelTicketModal.tsx` & `src/pages/PosWorkspacePage.tsx`: "Batalkan" action button on `SEDANG PARKIR` (desktop table & mobile cards), modal with mandatory reason, offline `sync_queue` fallback, and keyboard shortcut guard.
   - `src/pages/ShiftsPage.tsx`: `Batal` & `Perlu Review` badges on shift cards/rows + quick link to Log Audit.
   - `src/components/audit/ExceptionAuditTab.tsx`, `src/utils/exportAuditExceptionsXlsx.ts`, `src/pages/ReportsPage.tsx`, `src/App.tsx`: 3 summary cards, responsive filter bar, `.xlsx` export, desktop table / mobile card list with "Setujui" & "Mencurigakan" actions, linked from the VIP KPI card ("Lihat Audit →") and `ShiftsPage`.

## Verification Evidence
- `npm run typecheck`: exit code 0
- `npm run typecheck:functions`: exit code 0
- `npm run build`: exit code 0
- `EXPLAIN QUERY PLAN` on `exception_audit_logs`: `SEARCH exception_audit_logs USING INDEX idx_audit_month_type (billing_month=? AND action_type=?)`
- Local `wrangler pages dev dist` API checks:
  - `POST /api/parking/cancel` without reason -> `400`
  - `POST /api/parking/cancel` by `PETUGAS` -> `200`, `status = CANCELLED`, `review_status = PENDING_REVIEW`, `normal_rate = 5000`
  - `POST /api/audit/exceptions/:id/review` by `PETUGAS` -> `403`
  - `GET /api/audit/exceptions` by `PENGAWAS` -> `200`, `total = 1`, `cancelled_count = 1`
  - `POST /api/audit/exceptions/:id/review` by `PENGAWAS` -> `200`, `review_status = APPROVED`, `reviewed_by_name = Siti Rahmawati`
