-- Phase 17: Extend exception_audit_logs action_type CHECK constraint
-- to support manual emergency gate override audit entries ('GATE_OVERRIDE')
-- without deleting any existing audit records.

PRAGMA defer_foreign_keys = ON;

CREATE TABLE exception_audit_logs_new (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL UNIQUE,
  ticket_number TEXT NOT NULL,
  plate_number TEXT NOT NULL,
  vehicle_type_name TEXT NOT NULL,
  normal_rate INTEGER NOT NULL DEFAULT 0,
  action_type TEXT NOT NULL CHECK (action_type IN ('CANCELLED', 'VIP', 'LOST_TICKET', 'DOWNGRADE', 'GATE_OVERRIDE')),
  reason_category TEXT NOT NULL,
  reason_notes TEXT,
  shift_id INTEGER REFERENCES shifts(id),
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  review_status TEXT NOT NULL CHECK (review_status IN ('PENDING_REVIEW', 'APPROVED', 'FLAGGED')) DEFAULT 'PENDING_REVIEW',
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_by_name TEXT,
  reviewed_at TEXT,
  review_notes TEXT,
  billing_month TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO exception_audit_logs_new (
  id, transaction_id, ticket_number, plate_number, vehicle_type_name,
  normal_rate, action_type, reason_category, reason_notes, shift_id,
  actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
  reviewed_at, review_notes, billing_month, created_at
)
SELECT
  id, transaction_id, ticket_number, plate_number, vehicle_type_name,
  normal_rate, action_type, reason_category, reason_notes, shift_id,
  actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
  reviewed_at, review_notes, billing_month, created_at
FROM exception_audit_logs;

DROP TABLE exception_audit_logs;
ALTER TABLE exception_audit_logs_new RENAME TO exception_audit_logs;

CREATE INDEX IF NOT EXISTS idx_audit_month_type
  ON exception_audit_logs(billing_month, action_type);

CREATE INDEX IF NOT EXISTS idx_audit_shift
  ON exception_audit_logs(shift_id);

CREATE INDEX IF NOT EXISTS idx_audit_month_created
  ON exception_audit_logs(billing_month, created_at DESC);
