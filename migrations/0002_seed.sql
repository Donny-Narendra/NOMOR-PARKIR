-- NOMOR-PARKIR Initial Seed Data

INSERT OR IGNORE INTO vehicle_types (id, name, flat_rate, shortcut_key, is_active) VALUES
  (1, 'Motor', 3000, '1', 1),
  (2, 'Mobil Pribadi', 5000, '2', 1),
  (3, 'Elf / Hiace', 15000, '3', 1),
  (4, 'Bus Pariwisata', 25000, '4', 1);

-- Default accounts:
-- admin / admin123 (ADMIN)
-- pengawas / pengawas123 (PENGAWAS)
-- petugas / petugas123 (PETUGAS)
INSERT OR IGNORE INTO users (id, username, password_hash, full_name, role, is_active) VALUES
  (1, 'admin', 'pbkdf2$100000$6479c5d5130d1fcfb2572d75d26cfee4$db0294fcf7d057e1a54e6ce5faa00d23cce4fcf4f0720251620dec7eb0f3df46', 'Administrator Utama', 'ADMIN', 1),
  (2, 'pengawas', 'pbkdf2$100000$85e50e9365c30fa5a9db75f4e1e17a5d$80decb3eabd69c682c986131e28cff000eeb8c9989f75176caf8c58e22d8918b', 'Siti Rahmawati', 'PENGAWAS', 1),
  (3, 'petugas', 'pbkdf2$100000$db9d9f9115f5254b9056b599d649915e$a29814a8e69545ee8fa5820bfc460266bd859a404417a5b214a0ac51b3965eb3', 'Budi Santoso', 'PETUGAS', 1);
