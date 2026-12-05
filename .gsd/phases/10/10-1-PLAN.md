---
phase: 10
plan: 1
wave: 1
gap_closure: false
---

# Plan 10.1: Migrasi Database D1, Tipe Domain Ketat & Offline Sync Queue (Dexie.js)

## Objective
Menyiapkan fondasi skema database Cloudflare D1 untuk tabel permanen `exception_audit_logs` (tahan *hard delete* `parking_transactions` bulan lama) beserta kolom audit pembatalan di `parking_transactions`, mendefinisikan tipe domain TypeScript ketat tanpa `any`, serta memperluas antrean offline `Dexie.js` (`sync_queue`) dan API client (`src/lib/api.ts`) agar pembatalan karcis tetap berjalan saat offline.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `migrations/0001_init.sql`
- `src/types/domain.ts`
- `functions/api/_lib/types.ts`
- `src/db/offlineDb.ts`
- `src/hooks/useOfflineSync.ts`
- `src/lib/api.ts`

## Tasks

<task type="auto">
  <name>Buat dan terapkan migrasi D1 0005_add_exception_audit_logs.sql</name>
  <files>
    migrations/0005_add_exception_audit_logs.sql
  </files>
  <action>
    Buat file migrasi SQL `migrations/0005_add_exception_audit_logs.sql` untuk Cloudflare D1:
    1. Tambahkan kolom audit ringan ke tabel `parking_transactions`:
       - `ALTER TABLE parking_transactions ADD COLUMN cancel_reason TEXT;`
       - `ALTER TABLE parking_transactions ADD COLUMN cancelled_by INTEGER REFERENCES users(id);`
       - `ALTER TABLE parking_transactions ADD COLUMN cancelled_at TEXT;`
       (Catatan: `users.id` bertipe `INTEGER PRIMARY KEY AUTOINCREMENT` pada `0001_init.sql`, sehingga foreign key harus `INTEGER REFERENCES users(id)`.)
    2. Buat tabel baru `exception_audit_logs`:
       - `id TEXT PRIMARY KEY` (UUID v4)
       - `transaction_id TEXT NOT NULL UNIQUE` (agar `INSERT OR IGNORE` idempoten per transaksi)
       - `ticket_number TEXT NOT NULL`
       - `plate_number TEXT NOT NULL`
       - `vehicle_type_name TEXT NOT NULL`
       - `normal_rate INTEGER NOT NULL DEFAULT 0`
       - `action_type TEXT NOT NULL CHECK (action_type IN ('CANCELLED', 'VIP'))`
       - `reason_category TEXT NOT NULL`
       - `reason_notes TEXT`
       - `shift_id INTEGER REFERENCES shifts(id)`
       - `actor_user_id INTEGER NOT NULL REFERENCES users(id)`
       - `actor_name TEXT NOT NULL`
       - `review_status TEXT NOT NULL CHECK (review_status IN ('PENDING_REVIEW', 'APPROVED', 'FLAGGED')) DEFAULT 'PENDING_REVIEW'`
       - `reviewed_by INTEGER REFERENCES users(id)`
       - `reviewed_by_name TEXT`
       - `reviewed_at TEXT`
       - `review_notes TEXT`
       - `billing_month TEXT NOT NULL`
       - `created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
    3. Buat 3 index wajib hemat kuota D1:
       - `CREATE INDEX IF NOT EXISTS idx_audit_month_type ON exception_audit_logs(billing_month, action_type);`
       - `CREATE INDEX IF NOT EXISTS idx_audit_review_status ON exception_audit_logs(review_status);`
       - `CREATE INDEX IF NOT EXISTS idx_audit_shift ON exception_audit_logs(shift_id);`
    4. Terapkan migrasi ke database D1 lokal menggunakan `npx wrangler d1 migrations apply nomor-parkir-db --local`.

    AVOID: Menggunakan tipe `TEXT` untuk kolom foreign key ke `users(id)` atau `shifts(id)` karena di `0001_init.sql` keduanya bertipe `INTEGER`.
    USE: `INTEGER REFERENCES users(id)` dan `UNIQUE` pada `transaction_id` agar `INSERT OR IGNORE` saat sync offline maupun `VIP` exit bersifat 100% idempoten.
  </action>
  <verify>
    npx wrangler d1 migrations apply nomor-parkir-db --local
    npx wrangler d1 execute nomor-parkir-db --local --command "SELECT name, sql FROM sqlite_master WHERE type='table' AND name='exception_audit_logs';"
  </verify>
  <done>
    Migrasi `0005_add_exception_audit_logs.sql` berhasil diterapkan ke D1 lokal, tabel `exception_audit_logs` dan ketiga index (`idx_audit_month_type`, `idx_audit_review_status`, `idx_audit_shift`) terverifikasi ada.
  </done>
</task>

<task type="auto">
  <name>Tambahkan tipe domain TypeScript ketat untuk Audit Pembatalan & VIP</name>
  <files>
    src/types/domain.ts
    functions/api/_lib/types.ts
  </files>
  <action>
    Perbarui `src/types/domain.ts` dan `functions/api/_lib/types.ts` tanpa menggunakan `any`:
    1. Tambahkan tipe union dan konstanta alasan:
       - `ExceptionActionType = 'CANCELLED' | 'VIP'`
       - `ExceptionReviewStatus = 'PENDING_REVIEW' | 'APPROVED' | 'FLAGGED'`
       - `CancelReasonCategory = 'Salah Input Plat' | 'Salah Jenis Kendaraan' | 'Kendaraan Batal Masuk' | 'Lainnya'`
    2. Perbarui interface `ParkingTransaction` dengan field opsional/nullable `cancel_reason?: string | null`, `cancelled_by?: number | null`, `cancelled_at?: string | null`.
    3. Perbarui interface `ShiftRecord` dengan field opsional `cancelled_count?: number` dan `pending_review_count?: number`.
    4. Tambahkan interface `ExceptionAuditLogItem`, `ExceptionAuditSummary` (`cancelled_count`, `cancelled_amount`, `vip_count`, `vip_amount`, `pending_review_count`), `ExceptionAuditListResponse` (`items`, `total`, `page`, `limit`, `summary`), `CancelParkingPayload` (`transaction_id`, `reason_category`, `reason_notes?`), dan `ReviewExceptionPayload` (`review_status: 'APPROVED' | 'FLAGGED'`, `review_notes?`).
    5. Perluas tipe operasi `SyncQueueItem` / `SyncBatchItem` untuk mendukung aksi `'CANCEL'` dengan payload `{ transaction_id, reason_category, reason_notes?, cancelled_at }`.
  </action>
  <verify>
    npm run typecheck
    npm run typecheck:functions
  </verify>
  <done>
    Seluruh tipe baru terdefinisi ketat tanpa `any` dan `npm run typecheck` serta `npm run typecheck:functions` lulus tanpa error.
  </done>
</task>

<task type="auto">
  <name>Dukungan offline sync_queue (CANCEL) dan API client methods</name>
  <files>
    src/db/offlineDb.ts
    src/hooks/useOfflineSync.ts
    src/lib/api.ts
  </files>
  <action>
    Perbarui lapisan offline & client API:
    1. Di `src/hooks/useOfflineSync.ts`, pastikan fungsi enqueue / sync mendukung operasi `'CANCEL'` yang mengirim item pembatalan ke `POST /api/sync/batch` dan menghapus/memperbarui status transaksi di `offlineDb.local_parked` secara lokal agar langsung hilang dari daftar SEDANG PARKIR saat offline.
    2. Di `src/lib/api.ts`, tambahkan method:
       - `api.parking.cancel(payload: CancelParkingPayload)` -> `POST /api/parking/cancel`
       - `api.audit.listExceptions(params: { billing_month?: string; action_type?: 'ALL' | ExceptionActionType; review_status?: 'ALL' | ExceptionReviewStatus; shift_id?: number; page?: number; limit?: number })` -> `GET /api/audit/exceptions`
       - `api.audit.reviewException(id: string, payload: ReviewExceptionPayload)` -> `POST /api/audit/exceptions/${id}/review`

    AVOID: Menghapus `sync_queue` atau membiarkan transaksi yang sudah dibatalkan offline tetap tampil di `local_parked`.
    USE: Hapus entri dari `offlineDb.local_parked` saat antrean `CANCEL` dibuat, dan biarkan `useOfflineSync` mengirimnya secara idempoten ke `POST /api/sync/batch`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `api.parking.cancel`, `api.audit.listExceptions`, `api.audit.reviewException`, dan operasi offline `CANCEL` pada `useOfflineSync.ts` terkompilasi bersih dengan TypeScript strict.
  </done>
</task>

## Must-Haves
- [ ] File migrasi `migrations/0005_add_exception_audit_logs.sql` valid dan diterapkan ke D1 lokal.
- [ ] Tabel `exception_audit_logs` memiliki 3 index (`idx_audit_month_type`, `idx_audit_review_status`, `idx_audit_shift`) dan constraint `UNIQUE(transaction_id)`.
- [ ] Tipe domain TypeScript ketat (`src/types/domain.ts`, `functions/api/_lib/types.ts`) mencakup `CANCELLED`/`VIP` audit dan offline `CANCEL` tanpa `any`.
- [ ] `src/lib/api.ts` dan `src/hooks/useOfflineSync.ts` siap dipakai oleh layer UI dan backend.

## Success Criteria
- [ ] `npx wrangler d1 migrations apply nomor-parkir-db --local` sukses
- [ ] `npm run typecheck` dan `npm run typecheck:functions` exit code 0
