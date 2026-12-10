-- Phase 14: Hybrid Entry System (Staff + Push Button Dispenser Opsi A & B),
-- App Settings (lost_ticket_fine), & Extended Exception Audit Action Types

PRAGMA defer_foreign_keys = ON;

-- 1. Safe rebuild of parking_transactions:
--    - Make plate_number nullable (DISPENSER mode does not capture plate at entry)
--    - Make vehicle_type_id nullable (DISPENSER Option A determines category at exit)
--    - Add entry_source ('STAFF' | 'DISPENSER', default 'STAFF')
--    - Preserve all 19 existing columns from 0001 + 0005 + 0006
CREATE TABLE parking_transactions_new (
  id TEXT PRIMARY KEY,
  ticket_number TEXT NOT NULL,
  plate_number TEXT,
  vehicle_type_id INTEGER REFERENCES vehicle_types(id),
  entry_source TEXT NOT NULL DEFAULT 'STAFF' CHECK (entry_source IN ('STAFF', 'DISPENSER')),
  entry_time TEXT NOT NULL,
  exit_time TEXT,
  entry_shift_id INTEGER NOT NULL REFERENCES shifts(id),
  exit_shift_id INTEGER REFERENCES shifts(id),
  status TEXT NOT NULL CHECK (status IN ('PARKED', 'COMPLETED', 'CANCELLED')),
  payment_method TEXT CHECK (payment_method IN ('CASH', 'QRIS', 'VIP')),
  amount INTEGER NOT NULL DEFAULT 0,
  is_vip INTEGER NOT NULL DEFAULT 0,
  vip_reason TEXT,
  billing_month TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  cancel_reason TEXT,
  cancelled_by INTEGER REFERENCES users(id),
  cancelled_at TEXT,
  reprint_count INTEGER NOT NULL DEFAULT 0
);

INSERT INTO parking_transactions_new (
  id, ticket_number, plate_number, vehicle_type_id, entry_source,
  entry_time, exit_time, entry_shift_id, exit_shift_id, status,
  payment_method, amount, is_vip, vip_reason, billing_month,
  created_at, cancel_reason, cancelled_by, cancelled_at, reprint_count
)
SELECT
  id, ticket_number, plate_number, vehicle_type_id, 'STAFF',
  entry_time, exit_time, entry_shift_id, exit_shift_id, status,
  payment_method, amount, is_vip, vip_reason, billing_month,
  created_at, cancel_reason, cancelled_by, cancelled_at, reprint_count
FROM parking_transactions;

DROP TABLE parking_transactions;
ALTER TABLE parking_transactions_new RENAME TO parking_transactions;

-- Recreate all active optimized indexes (0001 + 0003 + 0007) plus idx_pt_entry_source
CREATE INDEX IF NOT EXISTS idx_parking_transactions_ticket_number
  ON parking_transactions(ticket_number);

CREATE INDEX IF NOT EXISTS idx_parking_transactions_plate_number
  ON parking_transactions(plate_number);

CREATE INDEX IF NOT EXISTS idx_tx_entry_time
  ON parking_transactions(entry_time);

CREATE INDEX IF NOT EXISTS idx_tx_status_entry
  ON parking_transactions(status, entry_time DESC);

CREATE INDEX IF NOT EXISTS idx_tx_exit_shift_status
  ON parking_transactions(exit_shift_id, status);

CREATE INDEX IF NOT EXISTS idx_tx_month_status_entry
  ON parking_transactions(billing_month, status, entry_time DESC);

CREATE INDEX IF NOT EXISTS idx_pt_entry_source
  ON parking_transactions(entry_source);

-- 2. Global application settings table + initial lost_ticket_fine seed
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO app_settings (key, value) VALUES ('lost_ticket_fine', '0');

-- 3. Safe rebuild of exception_audit_logs to extend action_type CHECK constraint
CREATE TABLE exception_audit_logs_new (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL UNIQUE,
  ticket_number TEXT NOT NULL,
  plate_number TEXT NOT NULL,
  vehicle_type_name TEXT NOT NULL,
  normal_rate INTEGER NOT NULL DEFAULT 0,
  action_type TEXT NOT NULL CHECK (action_type IN ('CANCELLED', 'VIP', 'LOST_TICKET', 'DOWNGRADE')),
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
