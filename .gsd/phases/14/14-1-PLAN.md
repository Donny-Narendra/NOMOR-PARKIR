---
phase: 14
plan: 1
wave: 1
depends_on: []
files_modified:
  - migrations/0008_hybrid_dispenser_support.sql
  - src/types/domain.ts
  - src/lib/api.ts
  - src/lib/exportReport.ts
  - src/components/CancelTicketModal.tsx
  - src/pages/PosWorkspacePage.tsx
  - src/pages/ReportsPage.tsx
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Tabel parking_transactions mendukung entry_source ('STAFF' | 'DISPENSER', default 'STAFF') serta plate_number NULL dan vehicle_type_id NULL tanpa kehilangan data transaksi lama."
    - "Seluruh index aktif parking_transactions dari migrasi 0001–0007 (cakupan status, billing_month, ticket_number, plate_number, exit_shift_id, entry_time) beserta index baru idx_pt_entry_source terpasang utuh setelah rebuild tabel."
    - "Tabel app_settings ada di D1 lokal dengan seed awal key='lost_ticket_fine' bernilai '0'."
    - "Tabel exception_audit_logs menerima action_type IN ('CANCELLED', 'VIP', 'LOST_TICKET', 'DOWNGRADE') beserta seluruh index aktifnya."
    - "Tipe domain TypeScript ketat (0 tipe any) serta null-safety di consumer UI/export lulus npm run typecheck dan npm run typecheck:functions."
  artifacts:
    - "migrations/0008_hybrid_dispenser_support.sql"
    - "src/types/domain.ts"
    - "src/lib/api.ts"
  key_links:
    - "api.settings.get() dan api.settings.update() di src/lib/api.ts terikat ke AppSettingsResponse dan UpdateAppSettingsPayload di src/types/domain.ts."
    - "PosWorkspacePage, ReportsPage, CancelTicketModal, dan exportReport aman terhadap plate_number: null dan vehicle_name: null."
---

# Plan 14.1: Migrasi Database D1 Hybrid Dispenser, Tipe Domain Ketat & Null-Safety Frontend

<objective>
Menyiapkan fondasi skema Cloudflare D1 (`migrations/0008_hybrid_dispenser_support.sql`) agar mendukung transaksi masuk hybrid (`STAFF` dan `DISPENSER` Opsi A/B), pengaturan global denda karcis hilang (`app_settings`), serta kategori audit baru (`LOST_TICKET`, `DOWNGRADE`), sekaligus memperbarui tipe domain TypeScript ketat (`src/types/domain.ts`), API client (`src/lib/api.ts`), dan null-safety pada consumer UI/export yang membaca `plate_number` & `vehicle_name`.

Purpose: Menjadi kontrak data tunggal yang aman secara tipe (strict TypeScript tanpa `any`) dan tidak merusak transaksi Petugas lama sebelum Wave 2 (Backend API & Printer QR) berjalan paralel.
Output: File migrasi D1 `0008_hybrid_dispenser_support.sql` yang sudah diterapkan lokal, tipe domain & client API hybrid, dan kode frontend yang tetap lulus `tsc --noEmit`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `migrations/0001_init.sql`
- `migrations/0003_d1_indexes.sql`
- `migrations/0005_add_exception_audit_logs.sql`
- `migrations/0006_add_reprint_count.sql`
- `migrations/0007_d1_index_optimization.sql`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `src/lib/exportReport.ts`
- `src/components/CancelTicketModal.tsx`
- `src/pages/PosWorkspacePage.tsx`
- `src/pages/ReportsPage.tsx`
</context>

<tasks>

<task type="auto">
  <name>Buat dan terapkan migrasi D1 0008_hybrid_dispenser_support.sql</name>
  <files>
    migrations/0008_hybrid_dispenser_support.sql
  </files>
  <action>
    Berdasarkan audit migrasi `0001_init.sql` hingga `0007_d1_index_optimization.sql`, buat file `migrations/0008_hybrid_dispenser_support.sql` dengan 3 bagian aman SQLite/D1:

    1. **Rebuild aman tabel `parking_transactions`** (karena `0001_init.sql` mendefinisikan `plate_number TEXT NOT NULL` dan `vehicle_type_id INTEGER NOT NULL`):
       - Mulai dengan `PRAGMA defer_foreign_keys = ON;`.
       - Buat tabel `parking_transactions_new` yang mempertahankan **seluruh 19 kolom lama** dari `0001` + `0005` + `0006` ditambah kolom baru `entry_source`:
         - `id TEXT PRIMARY KEY`
         - `ticket_number TEXT NOT NULL`
         - `plate_number TEXT` (NULLABLE untuk Dispenser)
         - `vehicle_type_id INTEGER REFERENCES vehicle_types(id)` (NULLABLE untuk Dispenser Opsi A)
         - `entry_source TEXT NOT NULL DEFAULT 'STAFF' CHECK (entry_source IN ('STAFF', 'DISPENSER'))`
         - `entry_time TEXT NOT NULL`
         - `exit_time TEXT`
         - `entry_shift_id INTEGER NOT NULL REFERENCES shifts(id)`
         - `exit_shift_id INTEGER REFERENCES shifts(id)`
         - `status TEXT NOT NULL CHECK (status IN ('PARKED', 'COMPLETED', 'CANCELLED'))`
         - `payment_method TEXT CHECK (payment_method IN ('CASH', 'QRIS', 'VIP'))`
         - `amount INTEGER NOT NULL DEFAULT 0`
         - `is_vip INTEGER NOT NULL DEFAULT 0`
         - `vip_reason TEXT`
         - `billing_month TEXT NOT NULL`
         - `created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
         - `cancel_reason TEXT`
         - `cancelled_by INTEGER REFERENCES users(id)`
         - `cancelled_at TEXT`
         - `reprint_count INTEGER NOT NULL DEFAULT 0`
       - Salin seluruh data lama secara eksplisit per kolom dengan `'STAFF'` sebagai `entry_source`:
         `INSERT INTO parking_transactions_new (id, ticket_number, plate_number, vehicle_type_id, entry_source, entry_time, exit_time, entry_shift_id, exit_shift_id, status, payment_method, amount, is_vip, vip_reason, billing_month, created_at, cancel_reason, cancelled_by, cancelled_at, reprint_count) SELECT id, ticket_number, plate_number, vehicle_type_id, 'STAFF', entry_time, exit_time, entry_shift_id, exit_shift_id, status, payment_method, amount, is_vip, vip_reason, billing_month, created_at, cancel_reason, cancelled_by, cancelled_at, reprint_count FROM parking_transactions;`
       - `DROP TABLE parking_transactions;`
       - `ALTER TABLE parking_transactions_new RENAME TO parking_transactions;`
       - Buat ulang seluruh index aktif hasil optimasi `0001` + `0003` + `0007` (mencakup status, billing_month, ticket_number, plate_number, exit_shift_id, entry_time tanpa duplikasi index redundant yang menambah write amplification D1) + index baru `idx_pt_entry_source`:
         - `CREATE INDEX IF NOT EXISTS idx_parking_transactions_ticket_number ON parking_transactions(ticket_number);`
         - `CREATE INDEX IF NOT EXISTS idx_parking_transactions_plate_number ON parking_transactions(plate_number);`
         - `CREATE INDEX IF NOT EXISTS idx_tx_entry_time ON parking_transactions(entry_time);`
         - `CREATE INDEX IF NOT EXISTS idx_tx_status_entry ON parking_transactions(status, entry_time DESC);`
         - `CREATE INDEX IF NOT EXISTS idx_tx_exit_shift_status ON parking_transactions(exit_shift_id, status);`
         - `CREATE INDEX IF NOT EXISTS idx_tx_month_status_entry ON parking_transactions(billing_month, status, entry_time DESC);`
         - `CREATE INDEX IF NOT EXISTS idx_pt_entry_source ON parking_transactions(entry_source);`

    2. **Tabel `app_settings` + seed awal**:
       ```sql
       CREATE TABLE IF NOT EXISTS app_settings (
         key TEXT PRIMARY KEY,
         value TEXT NOT NULL,
         updated_at TEXT NOT NULL DEFAULT (datetime('now'))
       );
       INSERT OR IGNORE INTO app_settings (key, value) VALUES ('lost_ticket_fine', '0');
       ```

    3. **Rebuild aman tabel `exception_audit_logs`** (memperluas `CHECK` constraint `action_type` dari `('CANCELLED', 'VIP')` menjadi `('CANCELLED', 'VIP', 'LOST_TICKET', 'DOWNGRADE')`):
       - Buat `exception_audit_logs_new` dengan seluruh 19 kolom identik `0005_add_exception_audit_logs.sql`, namun `action_type TEXT NOT NULL CHECK (action_type IN ('CANCELLED', 'VIP', 'LOST_TICKET', 'DOWNGRADE'))`.
       - Salin seluruh data lama dari `exception_audit_logs`, `DROP TABLE exception_audit_logs`, `ALTER TABLE exception_audit_logs_new RENAME TO exception_audit_logs`.
       - Buat ulang 3 index aktif dari `0005` + `0007`:
         - `CREATE INDEX IF NOT EXISTS idx_audit_month_type ON exception_audit_logs(billing_month, action_type);`
         - `CREATE INDEX IF NOT EXISTS idx_audit_shift ON exception_audit_logs(shift_id);`
         - `CREATE INDEX IF NOT EXISTS idx_audit_month_created ON exception_audit_logs(billing_month, created_at DESC);`

    4. Terapkan migrasi ke database D1 lokal: `npx wrangler d1 migrations apply nomor-parkir-db --local`.

    AVOID:
    - Menjalankan `ALTER TABLE ... ALTER COLUMN` (tidak didukung SQLite) atau lupa menyalin kolom `cancel_reason`, `cancelled_by`, `cancelled_at`, dan `reprint_count` dari migrasi `0005` & `0006`.
    - Menjalankan `--remote` (dilarang tanpa otorisasi eksplisit user).
    - Membuat ulang index single-column redundant (`status`, `billing_month`, `review_status`) yang sengaja sudah dihapus di `0007_d1_index_optimization.sql` karena sudah tercover composite index leading column.
  </action>
  <verify>
    npx wrangler d1 migrations apply nomor-parkir-db --local
    npx wrangler d1 execute nomor-parkir-db --local --command "PRAGMA table_info(parking_transactions);"
    npx wrangler d1 execute nomor-parkir-db --local --command "SELECT name, tbl_name FROM sqlite_master WHERE type='index' AND tbl_name IN ('parking_transactions','exception_audit_logs') ORDER BY tbl_name, name;"
    npx wrangler d1 execute nomor-parkir-db --local --command "SELECT key, value FROM app_settings;"
    npx wrangler d1 execute nomor-parkir-db --local --command "SELECT sql FROM sqlite_master WHERE type='table' AND name='exception_audit_logs';"
  </verify>
  <done>
    Migrasi `0008_hybrid_dispenser_support.sql` berhasil diterapkan ke D1 lokal; `parking_transactions` memiliki `entry_source` (default `'STAFF'`), `plate_number` (`notnull=0`), `vehicle_type_id` (`notnull=0`), 7 index aktif termasuk `idx_pt_entry_source`; `app_settings` memiliki baris `lost_ticket_fine='0'`; dan `exception_audit_logs` memiliki CHECK constraint dengan 4 nilai (`CANCELLED`, `VIP`, `LOST_TICKET`, `DOWNGRADE`).
  </done>
</task>

<task type="auto">
  <name>Perbarui tipe domain TypeScript ketat dan method API settings</name>
  <files>
    src/types/domain.ts
    src/lib/api.ts
  </files>
  <action>
    1. Di `src/types/domain.ts` (strict TypeScript, 0 tipe `any`):
       - Tambahkan union & interface baru:
         - `export type EntrySource = 'STAFF' | 'DISPENSER';`
         - `export type DeviceOperationalMode = 'STAFF' | 'DISPENSER';`
         - `export type DispenserLaneMode = 'OPTION_A_GENERAL' | 'OPTION_B_LOCKED';`
         - `export interface DispenserDeviceConfig { deviceMode: DeviceOperationalMode; laneMode: DispenserLaneMode; lockedVehicleTypeId: number | null; cooldownSeconds: number; audioEnabled: boolean; darkIdleMode: boolean; paperRollCapacity: number; paperRollUsed: number; }`
         - `export interface AppSettingsResponse { lost_ticket_fine: number; }`
         - `export interface UpdateAppSettingsPayload { lost_ticket_fine: number; }`
       - Perbarui `ParkingTransaction`:
         - `plate_number: string | null;`
         - `vehicle_type_id: number | null;`
         - `vehicle_name: string | null;`
         - `shortcut_key: string | null;`
         - `entry_source?: EntrySource;`
       - Perbarui `ParkingEntryPayload`:
         - `id?: string;`
         - `entry_source?: EntrySource;`
         - `plate_number?: string | null;`
         - `vehicle_type_id?: number | null;`
         - `device_prefix?: string;`
       - Perbarui `ParkingEntrySyncPayload`:
         - `entry_source?: EntrySource;`
         - `plate_number: string | null;`
         - `vehicle_type_id: number | null;`
       - Perbarui `SyncBatchResponse`:
         - Tambahkan `skipped_already_claimed?: string[];`
       - Perbarui `ExceptionActionType`:
         - `export type ExceptionActionType = 'CANCELLED' | 'VIP' | 'LOST_TICKET' | 'DOWNGRADE';`
       - Perbarui `ExportMonthTransactionRow`:
         - `plate_number: string | null;`
         - `vehicle_name: string | null;`

    2. Di `src/lib/api.ts`:
       - Import `AppSettingsResponse` dan `UpdateAppSettingsPayload` dari `../types/domain`.
       - Tambahkan namespace `api.settings`:
         - `get: (): Promise<AppSettingsResponse> => requestJson<AppSettingsResponse>('/api/master/settings', { method: 'GET' })`
         - `update: (payload: UpdateAppSettingsPayload): Promise<AppSettingsResponse> => requestJson<AppSettingsResponse>('/api/master/settings', { method: 'PUT', body: JSON.stringify(payload) })`

    AVOID: Menggunakan `any` atau membuat `plate_number` tetap `string` non-nullable yang akan menutupi bug runtime saat data Dispenser Opsi A datang dari D1.
  </action>
  <verify>
    Select-String -Path src/types/domain.ts, src/lib/api.ts -Pattern "\bany\b"
  </verify>
  <done>
    Semua tipe hybrid dan method `api.settings.get` / `api.settings.update` terdefinisi ketat tanpa `any`.
  </done>
</task>

<task type="auto">
  <name>Pastikan null-safety plate_number dan vehicle_name di consumer UI/export</name>
  <files>
    src/pages/PosWorkspacePage.tsx
    src/pages/ReportsPage.tsx
    src/components/CancelTicketModal.tsx
    src/lib/exportReport.ts
  </files>
  <action>
    Perbarui seluruh titik akses `tx.plate_number` dan `tx.vehicle_name` pada file frontend yang terdampak perubahan tipe nullable dari Task 2 agar transaksi `DISPENSER` (tanpa plat / Opsi A tanpa kategori kendaraan) tidak pernah melempar `TypeError` saat dirender, dicari, atau diekspor:
    1. `src/pages/PosWorkspacePage.tsx`:
       - Pencarian lokal `F2` (`(tx.plate_number ?? '').toUpperCase().includes(q)`).
       - Payload cetak & pesan toast sukses/error memakai coalescing aman (`tx.plate_number ?? '-'`, `tx.vehicle_name ?? 'Ditentukan di Keluar'`).
       - Tampilan daftar SEDANG PARKIR (tabel Desktop & Card List Mobile) dan panel pembayaran keluar: jika `plate_number` kosong/`null`, tampilkan badge/teks rapi `Tanpa Plat` atau `—` dengan penanda kecil `Dispenser` jika `tx.entry_source === 'DISPENSER'`; jika `vehicle_name` kosong/`null`, tampilkan `Ditentukan di Keluar`.
    2. `src/pages/ReportsPage.tsx`:
       - Tampilan tabel & card list transaksi: gunakan `tx.plate_number || '—'` dan `tx.vehicle_name || 'Ditentukan di Keluar'`.
    3. `src/components/CancelTicketModal.tsx`:
       - Gunakan `transaction.plate_number || '—'` dan `transaction.vehicle_name || 'Ditentukan di Keluar'`.
    4. `src/lib/exportReport.ts`:
       - Coalesce `tx.plate_number ?? '-'` dan `tx.vehicle_name ?? 'Ditentukan di Keluar'` di export CSV, Excel HTML, dan PDF Print.
    5. Pastikan juga file `src/utils/exportMonthBackupXlsx.ts` (jika ikut kena typecheck dari `ExportMonthTransactionRow`) dicek — apabila `npm run typecheck` menyorotnya, tambahkan coalescing `row.plate_number ?? '-'` dan `row.vehicle_name ?? 'Ditentukan di Keluar'`.

    AVOID: Mengubah logika alur kerja Staff normal (input plat wajib di form Pos Parkir Staff, keyboard shortcut `1-4`/`Enter`/`F2`, atau alur bayar keluar).
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `npm run typecheck` lulus (exit code 0) tanpa error TypeScript di seluruh `src/`.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npx wrangler d1 migrations apply nomor-parkir-db --local` sukses tanpa error
- [ ] `parking_transactions` mengizinkan `plate_number IS NULL` dan `vehicle_type_id IS NULL` serta punya kolom `entry_source` + index `idx_pt_entry_source`
- [ ] `app_settings` memiliki `lost_ticket_fine = '0'`
- [ ] `exception_audit_logs` memiliki `CHECK (action_type IN ('CANCELLED', 'VIP', 'LOST_TICKET', 'DOWNGRADE'))`
- [ ] `npm run typecheck` exit code 0 dengan 0 tipe `any`
</verification>

<success_criteria>
- [ ] All 3 tasks verified
- [ ] All must-haves confirmed
</success_criteria>
