-- Phase 10: Exception Audit Logs (CANCELLED & VIP) + Light Cancel Columns on parking_transactions

ALTER TABLE parking_transactions ADD COLUMN cancel_reason TEXT;
ALTER TABLE parking_transactions ADD COLUMN cancelled_by INTEGER REFERENCES users(id);
ALTER TABLE parking_transactions ADD COLUMN cancelled_at TEXT;

CREATE TABLE IF NOT EXISTS exception_audit_logs (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL UNIQUE,
  ticket_number TEXT NOT NULL,
  plate_number TEXT NOT NULL,
  vehicle_type_name TEXT NOT NULL,
  normal_rate INTEGER NOT NULL DEFAULT 0,
  action_type TEXT NOT NULL CHECK (action_type IN ('CANCELLED', 'VIP')),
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

CREATE INDEX IF NOT EXISTS idx_audit_month_type ON exception_audit_logs(billing_month, action_type);
CREATE INDEX IF NOT EXISTS idx_audit_review_status ON exception_audit_logs(review_status);
CREATE INDEX IF NOT EXISTS idx_audit_shift ON exception_audit_logs(shift_id);
