-- Wave 3: Cloudflare D1 Index Optimization & Write Amplification Reduction
-- 1. Drop redundant / low-cardinality standalone indexes that duplicate composite prefixes
DROP INDEX IF EXISTS idx_parking_transactions_status;
DROP INDEX IF EXISTS idx_parking_transactions_billing_month;
DROP INDEX IF EXISTS idx_audit_review_status;

-- 2. Upgrade single/2-column indexes to covering/ordered composite indexes (drop superseded ones to keep write cost low)
DROP INDEX IF EXISTS idx_tx_exit_shift;
CREATE INDEX IF NOT EXISTS idx_tx_exit_shift_status
  ON parking_transactions(exit_shift_id, status);

DROP INDEX IF EXISTS idx_tx_month_status;
CREATE INDEX IF NOT EXISTS idx_tx_month_status_entry
  ON parking_transactions(billing_month, status, entry_time DESC);

-- 3. Add date-ordered month index for exception audit pagination
CREATE INDEX IF NOT EXISTS idx_audit_month_created
  ON exception_audit_logs(billing_month, created_at DESC);
