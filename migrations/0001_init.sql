-- NOMOR-PARKIR Initial Schema (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'PENGAWAS', 'PETUGAS')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS vehicle_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  flat_rate INTEGER NOT NULL CHECK (flat_rate >= 0),
  shortcut_key TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  opening_cash INTEGER NOT NULL DEFAULT 0,
  expected_cash INTEGER NOT NULL DEFAULT 0,
  actual_cash INTEGER,
  expected_qris INTEGER NOT NULL DEFAULT 0,
  vip_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'CLOSED', 'VERIFIED')),
  verified_by INTEGER REFERENCES users(id),
  notes TEXT
);

CREATE TABLE IF NOT EXISTS parking_transactions (
  id TEXT PRIMARY KEY,
  ticket_number TEXT NOT NULL,
  plate_number TEXT NOT NULL,
  vehicle_type_id INTEGER NOT NULL REFERENCES vehicle_types(id),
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_parking_transactions_status
  ON parking_transactions(status);

CREATE INDEX IF NOT EXISTS idx_parking_transactions_billing_month
  ON parking_transactions(billing_month);

CREATE INDEX IF NOT EXISTS idx_parking_transactions_ticket_number
  ON parking_transactions(ticket_number);

CREATE INDEX IF NOT EXISTS idx_parking_transactions_plate_number
  ON parking_transactions(plate_number);

CREATE TABLE IF NOT EXISTS monthly_summaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  billing_month TEXT NOT NULL,
  vehicle_type_id INTEGER NOT NULL REFERENCES vehicle_types(id),
  total_vehicles INTEGER NOT NULL DEFAULT 0,
  total_cash_count INTEGER NOT NULL DEFAULT 0,
  total_cash_amount INTEGER NOT NULL DEFAULT 0,
  total_qris_count INTEGER NOT NULL DEFAULT 0,
  total_qris_amount INTEGER NOT NULL DEFAULT 0,
  total_vip_count INTEGER NOT NULL DEFAULT 0,
  closed_at TEXT NOT NULL,
  UNIQUE (billing_month, vehicle_type_id)
);
