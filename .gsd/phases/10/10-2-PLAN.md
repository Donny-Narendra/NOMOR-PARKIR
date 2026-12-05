---
phase: 10
plan: 2
wave: 2
gap_closure: false
---

# Plan 10.2: Backend API Pembatalan, Pencatatan VIP Otomatis & Audit Pengawas/Admin

## Objective
Mengimplementasikan seluruh endpoint Cloudflare Pages Functions untuk pembatalan transaksi (`POST /api/parking/cancel`), pencatatan otomatis transaksi `VIP` ke `exception_audit_logs` di `POST /api/parking/exit` dan `POST /api/sync/batch`, dukungan aksi offline `CANCEL` di `POST /api/sync/batch`, endpoint daftar & review Log Audit (`GET /api/audit/exceptions` & `POST /api/audit/exceptions/:id/review`) khusus `PENGAWAS` & `ADMIN`, serta ringkasan hitungan audit per shift di `GET /api/shifts`.

## Context
Load these files for context:
- `migrations/0005_add_exception_audit_logs.sql`
- `functions/api/_lib/auth-middleware.ts`
- `functions/api/_lib/types.ts`
- `functions/api/parking/exit.ts`
- `functions/api/sync/batch.ts`
- `functions/api/shifts/index.ts`

## Tasks

<task type="auto">
  <name>Implementasikan POST /api/parking/cancel dengan RBAC & atomic batch</name>
  <files>
    functions/api/parking/cancel.ts
  </files>
  <action>
    Buat Cloudflare Pages Function `functions/api/parking/cancel.ts` (diakses oleh `PETUGAS`, `PENGAWAS`, `ADMIN`):
    1. Validasi payload `{ transaction_id, reason_category, reason_notes }`:
       - `transaction_id` dan `reason_category` wajib diisi (`400 Bad Request` jika kosong).
       - Jika `reason_category === 'Lainnya'`, `reason_notes` wajib diisi minimal 5 karakter setelah `.trim()` (`400 Bad Request`).
    2. Ambil data transaksi + `vehicle_types.flat_rate` & `vehicle_types.name` dari D1 berdasarkan `transaction_id` (`404` jika tidak ditemukan).
    3. Validasi RBAC & status transaksi:
       - Jika `tx.status === 'CANCELLED'` -> `409 Conflict` ("Transaksi sudah dibatalkan sebelumnya").
       - Jika user ber-role `PETUGAS` dan `tx.status !== 'PARKED'` -> `403 Forbidden` ("Petugas hanya dapat membatalkan transaksi yang masih berstatus PARKED").
       - Jika user ber-role `PENGAWAS` atau `ADMIN`: boleh membatalkan `PARKED` maupun `COMPLETED`.
    4. Tentukan status review:
       - Jika pelaku `PENGAWAS` atau `ADMIN`: `review_status = 'APPROVED'`, `reviewed_by = user.id`, `reviewed_by_name = user.full_name`, `reviewed_at = nowIso`.
       - Jika pelaku `PETUGAS`: `review_status = 'PENDING_REVIEW'`, `reviewed_by = null`, `reviewed_by_name = null`, `reviewed_at = null`.
    5. Jalankan `env.DB.batch([...])` secara atomik:
       - Statement 1: `UPDATE parking_transactions SET status = 'CANCELLED', amount = 0, cancel_reason = ?, cancelled_by = ?, cancelled_at = ? WHERE id = ? AND status IN ('PARKED', 'COMPLETED')`
       - Statement 2: `INSERT OR IGNORE INTO exception_audit_logs (id, transaction_id, ticket_number, plate_number, vehicle_type_name, normal_rate, action_type, reason_category, reason_notes, shift_id, actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name, reviewed_at, billing_month, created_at) VALUES (...)`
    6. Kembalikan `200 OK` dengan detail transaksi yang dibatalkan dan entri audit yang dibuat.

    AVOID: Melakukan `UPDATE` dan `INSERT` secara terpisah tanpa `env.DB.batch([...])`.
    USE: `env.DB.batch([...])` agar perubahan `parking_transactions` dan penulisan `exception_audit_logs` selalu atomik.
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    `functions/api/parking/cancel.ts` mengembalikan `400` jika alasan kosong/catatan Lainnya < 5 karakter, `403` jika `PETUGAS` mencoba membatalkan `COMPLETED`, dan `200` dengan eksekusi atomik ke D1.
  </done>
</task>

<task type="auto">
  <name>Perbarui POST /api/parking/exit & POST /api/sync/batch untuk VIP & offline CANCEL</name>
  <files>
    functions/api/parking/exit.ts
    functions/api/sync/batch.ts
  </files>
  <action>
    1. Di `functions/api/parking/exit.ts`:
       - Saat transaksi keluar menggunakan metode `VIP` (`payment_method === 'VIP'` / `is_vip = 1`), sertakan statement `INSERT OR IGNORE INTO exception_audit_logs (...)` di dalam batch/eksekusi setelah update exit berhasil, dengan `action_type = 'VIP'`, `normal_rate = vehicle_type.flat_rate`, `reason_category = vip_reason`, `actor_user_id = user.id`, `actor_name = user.full_name`, `review_status = (user.role === 'PETUGAS' ? 'PENDING_REVIEW' : 'APPROVED')`, `billing_month = tx.billing_month`.
    2. Di `functions/api/sync/batch.ts`:
       - Pada cabang `EXIT` ketika `is_vip === 1` / `payment_method === 'VIP'`, jalankan `INSERT OR IGNORE INTO exception_audit_logs (...)` secara idempoten.
       - Tambahkan handler untuk operasi `'CANCEL'` di `POST /api/sync/batch`:
         * Validasi `reason_category` (jika `'Lainnya'`, `reason_notes` min 5 karakter).
         * Jika transaksi di D1 sudah `CANCELLED`, kembalikan status item idempoten (`skipped` / `synced`) tanpa error.
         * Jika `PETUGAS` mengirim cancel untuk transaksi `COMPLETED` saat offline, tolak item dengan error RBAC yang jelas tanpa memutus item batch lain.
         * Jalankan `env.DB.batch([...])` untuk meng-update `parking_transactions` (`status = 'CANCELLED'`, `amount = 0`, `cancel_reason`, `cancelled_by`, `cancelled_at`) dan `INSERT OR IGNORE INTO exception_audit_logs`.

    AVOID: Membiarkan sync ulang `POST /api/sync/batch` membuat baris duplikat di `exception_audit_logs`.
    USE: `INSERT OR IGNORE INTO exception_audit_logs` dengan kolom `transaction_id UNIQUE`.
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    Setiap transaksi keluar `VIP` (online & sync batch) otomatis tercatat di `exception_audit_logs` secara idempoten, dan aksi `CANCEL` offline disinkronkan dengan aman lewat `POST /api/sync/batch`.
  </done>
</task>

<task type="auto">
  <name>Implementasikan GET /api/audit/exceptions, POST /api/audit/exceptions/:id/review & hitungan shift</name>
  <files>
    functions/api/audit/exceptions.ts
    functions/api/audit/exceptions/[id]/review.ts
    functions/api/shifts/index.ts
  </files>
  <action>
    1. Buat `functions/api/audit/exceptions.ts` (khusus `PENGAWAS` & `ADMIN`; `PETUGAS` -> `403 Forbidden`):
       - Query params:
         * `billing_month` (default bulan berjalan `YYYY-MM`)
         * `action_type` (`ALL` | `CANCELLED` | `VIP`, default `ALL`)
         * `review_status` (`ALL` | `PENDING_REVIEW` | `APPROVED` | `FLAGGED`, default `ALL`)
         * `shift_id` (opsional integer)
         * `page` (default `1`)
         * `limit` (default `20`, maks `50`)
       - Pastikan klausa `WHERE billing_month = ?` selalu menjadi kondisi terdepan (leading predicate) agar SQLite/D1 menggunakan index `idx_audit_month_type` (bukan Full Table Scan).
       - Jalankan query `items` dengan `ORDER BY created_at DESC LIMIT ? OFFSET ?`, query `COUNT(*)` untuk `total`, dan query agregasi `summary` (`cancelled_count`, `cancelled_amount`, `vip_count`, `vip_amount`, `pending_review_count`) untuk `billing_month` (+ `shift_id` jika diset) tersebut.
    2. Buat `functions/api/audit/exceptions/[id]/review.ts` (khusus `PENGAWAS` & `ADMIN`; `PETUGAS` -> `403 Forbidden`):
       - Validasi payload `{ review_status: 'APPROVED' | 'FLAGGED', review_notes?: string }`.
       - Update `exception_audit_logs` untuk `id = params.id`: set `review_status`, `reviewed_by = user.id`, `reviewed_by_name = user.full_name`, `reviewed_at = nowIso`, `review_notes`. Kembalikan `404` jika `changes === 0`, atau `200 OK` dengan baris terbaru.
    3. Perbarui `functions/api/shifts/index.ts`:
       - Tambahkan subquery/LEFT JOIN terindeks (menggunakan `idx_audit_shift`) untuk menyertakan `cancelled_count` (`SUM(CASE WHEN action_type = 'CANCELLED' THEN 1 ELSE 0 END)`) dan `pending_review_count` (`SUM(CASE WHEN review_status = 'PENDING_REVIEW' THEN 1 ELSE 0 END)`) pada setiap item shift yang dikembalikan.

    AVOID: Melakukan query `GET /api/audit/exceptions` tanpa `LIMIT`/`OFFSET` atau tanpa filter `billing_month`.
    USE: Wajib `billing_month` + `LIMIT ? OFFSET ?` (maks 50) agar hemat kuota row read Cloudflare D1.
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    Endpoint `/api/audit/exceptions`, `/api/audit/exceptions/:id/review`, dan `/api/shifts` terkompilasi bersih, menegakkan RBAC `PENGAWAS`/`ADMIN`, serta menggunakan index `idx_audit_month_type` dan `idx_audit_shift`.
  </done>
</task>

## Must-Haves
- [ ] `POST /api/parking/cancel` memvalidasi alasan wajib + catatan min 5 char untuk `Lainnya`, RBAC `PETUGAS` vs `PENGAWAS`/`ADMIN`, dan memakai `env.DB.batch([...])`.
- [ ] `POST /api/parking/exit` & `POST /api/sync/batch` mencatat transaksi `VIP` ke `exception_audit_logs` dan mendukung `CANCEL` secara idempoten.
- [ ] `GET /api/audit/exceptions` & `POST /api/audit/exceptions/:id/review` memblokir `PETUGAS` (`403`) dan memakai pagination `LIMIT`/`OFFSET` terindeks.
- [ ] `GET /api/shifts` menyertakan `cancelled_count` dan `pending_review_count` per shift.

## Success Criteria
- [ ] `npm run typecheck:functions` exit code 0 tanpa error maupun tipe `any`
