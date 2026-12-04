-- NOMOR-PARKIR D1 Quota Efficiency Indexes

CREATE INDEX IF NOT EXISTS idx_tx_exit_shift
  ON parking_transactions(exit_shift_id);

CREATE INDEX IF NOT EXISTS idx_tx_month_status
  ON parking_transactions(billing_month, status);

CREATE INDEX IF NOT EXISTS idx_tx_entry_time
  ON parking_transactions(entry_time);

CREATE INDEX IF NOT EXISTS idx_tx_status_entry
  ON parking_transactions(status, entry_time DESC);

CREATE INDEX IF NOT EXISTS idx_shifts_user_status
  ON shifts(user_id, status);

CREATE INDEX IF NOT EXISTS idx_shifts_opened_at
  ON shifts(opened_at);
