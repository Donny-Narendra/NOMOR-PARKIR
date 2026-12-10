---
phase: 15
plan: 2
wave: 2
depends_on:
  - 15-1
files_modified:
  - functions/api/parking/exit-offline-claim.ts
  - functions/api/parking/lost-ticket.ts
  - functions/api/parking/bulk-cancel-dispenser.ts
  - functions/api/audit/exceptions.ts
autonomous: true
user_setup: []

must_haves:
  truths:
    - "POST /api/parking/exit-offline-claim memvalidasi UUID v4 & regex 6 digit /^[1-9][1-9]\\d{4}$/, menutup tiket PARKED jika sudah ada hari ini, menolak 409 jika sudah COMPLETED, atau membuat transaksi DISPENSER COMPLETED baru jika belum ada"
    - "POST /api/parking/lost-ticket mewajibkan plate_number & owner_note, menutup 1 karcis DISPENSER PARKED paling awal hari ini (atau insert COMPLETED baru jika kosong) dengan nominal flat_rate + (apply_fine ? lost_ticket_fine : 0), dan mencatat 1 baris LOST_TICKET ke exception_audit_logs secara atomik"
    - "POST /api/parking/bulk-cancel-dispenser hanya dapat diakses PENGAWAS & ADMIN, mengubah karcis dispenser PARKED terpilih menjadi CANCELLED secara atomik dan mencatat exception_audit_logs berstatus APPROVED"
    - "GET /api/audit/exceptions turut mengagregasi hitungan & nominal LOST_TICKET dan DOWNGRADE dalam 1 query ringkasan yang sama"
  artifacts:
    - "functions/api/parking/exit-offline-claim.ts"
    - "functions/api/parking/lost-ticket.ts"
    - "functions/api/parking/bulk-cancel-dispenser.ts"
    - "functions/api/audit/exceptions.ts diperbarui dengan agregasi LOST_TICKET & DOWNGRADE"
  key_links:
    - "Semua endpoint baru memperbarui totals shift OPEN via computeLiveShiftTotals dan menjaga kompatibilitas Dashboard/monthly_summaries"
---

# Plan 15.2: Backend API Klaim Offline Dispenser, Karcis Hilang + Denda, Bulk Cancel Iseng & Ringkasan Audit

<objective>
Mengimplementasikan 3 endpoint backend baru untuk skenario pengecualian operasional Pos Keluar Hybrid (`exit-offline-claim`, `lost-ticket`, dan `bulk-cancel-dispenser`) serta melengkapi agregasi ringkasan `GET /api/audit/exceptions` untuk kategori `LOST_TICKET` dan `DOWNGRADE`.

Purpose: Memberikan jalur pemulihan darurat yang aman saat dispenser offline, alur verifikasi STNK + denda yang teraudit untuk karcis hilang, dan alat pembersih massal karcis dispenser iseng bagi Pengawas/Admin.
Output: 3 Cloudflare Pages Functions baru di `functions/api/parking/` dan pembaruan `functions/api/audit/exceptions.ts`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- migrations/0008_hybrid_dispenser_support.sql
- src/types/domain.ts
- functions/api/parking/exit.ts
- functions/api/parking/cancel.ts
- functions/api/audit/exceptions.ts
</context>

<tasks>

<task type="auto">
  <name>Buat endpoint POST /api/parking/exit-offline-claim untuk klaim darurat dispenser offline</name>
  <files>functions/api/parking/exit-offline-claim.ts</files>
  <action>
    Buat Cloudflare Pages Function `functions/api/parking/exit-offline-claim.ts` (`onRequestPost`):
    1. Autentikasi RBAC: `requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS'])`.
    2. Validasi payload `OfflineClaimPayload`:
       - `id`: wajib UUID v4 (`/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i`).
       - `ticket_number`: wajib cocok regex `/^[1-9][1-9]\d{4}$/`.
       - `vehicle_type_id`: wajib bilangan bulat positif yang eksis di tabel `vehicle_types`.
       - `payment_method`: wajib `'CASH' | 'QRIS' | 'VIP'`; jika `'VIP'`, `vip_reason` wajib tidak kosong.
       - Shift `OPEN` milik user saat ini (sama seperti `exit.ts`) wajib ada; jika tidak ada kembalikan `400`.
    3. Cek karcis dengan `ticket_number` tersebut pada hari ini (rentang `todayStart` s/d `todayEnd` berdasarkan tanggal ISO UTC/hari ini dari `entry_time_estimate || nowIso`, misal `substr(entry_time, 1, 10) = ?` atau `entry_time >= ? AND entry_time < ?` agar memanfaatkan `idx_parking_transactions_ticket_number`):
       - Jika ditemukan baris berstatus `COMPLETED`: kembalikan `409 Conflict` (*"Nomor karcis ini sudah diproses keluar hari ini."*).
       - Jika ditemukan baris berstatus `PARKED`: proses keluar seperti `exit.ts` dengan `UPDATE parking_transactions SET vehicle_type_id = ?, status = 'COMPLETED', exit_time = ?, exit_shift_id = ?, payment_method = ?, amount = ?, is_vip = ?, vip_reason = ? WHERE id = ? AND status = 'PARKED'` (cek `meta.changes === 0` -> `409`).
       - Jika belum ditemukan: `INSERT INTO parking_transactions (id, ticket_number, plate_number, vehicle_type_id, entry_source, entry_time, exit_time, entry_shift_id, exit_shift_id, status, payment_method, amount, is_vip, vip_reason, billing_month, created_at) VALUES (?, ?, NULL, ?, 'DISPENSER', ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?)`, dengan `entry_time = entryTimeEstimate || nowIso`, `exit_time = nowIso`, `entry_shift_id = openShiftRow.id`, `exit_shift_id = openShiftRow.id`, `billing_month = nowIso.slice(0, 7)`.
    4. Hitung ulang live shift totals via `computeLiveShiftTotals`, lalu jalankan 1 `env.DB.batch` untuk memperbarui `shifts` (jika berubah) + `INSERT OR IGNORE INTO exception_audit_logs` bila `payment_method === 'VIP'`.
    5. Kembalikan `200` dengan `{ transaction, activeShift: updatedShift }`.
    AVOID: Membiarkan nomor karcis di luar format 6 digit `/^[1-9][1-9]\d{4}$/` masuk because format prefix dispenser wajib 2 digit (`11`–`99`) + 4 digit urut.
  </action>
  <verify>npm run typecheck:functions</verify>
  <done>`functions/api/parking/exit-offline-claim.ts` menangani kasus PARKED (update), COMPLETED (`409`), dan belum ada (insert DISPENSER COMPLETED) serta lolos `typecheck:functions`.</done>
</task>

<task type="auto">
  <name>Buat endpoint POST /api/parking/lost-ticket dengan verifikasi STNK, denda D1, & audit atomik</name>
  <files>functions/api/parking/lost-ticket.ts</files>
  <action>
    Buat Cloudflare Pages Function `functions/api/parking/lost-ticket.ts` (`onRequestPost`):
    1. Autentikasi RBAC: `requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS'])`.
    2. Validasi payload `LostTicketPayload`:
       - `id`: wajib UUID v4.
       - `plate_number`: wajib string tidak kosong (trim + uppercase, minimal 3 karakter, hasil verifikasi STNK).
       - `owner_note`: wajib string tidak kosong (trim, minimal 3 karakter — nama/HP/identitas singkat dari KTP/SIM).
       - `vehicle_type_id`: wajib bilangan bulat positif.
       - `payment_method`: wajib `'CASH' | 'QRIS'` (tolak `'VIP'` dengan `400`).
       - `apply_fine`: wajib boolean.
       - Shift `OPEN` milik user wajib ada (`400` jika tidak ada).
    3. Dalam 1 `env.DB.batch` pembacaan awal, ambil:
       - `vehicle_types` by `vehicle_type_id`
       - `app_settings WHERE key = 'lost_ticket_fine'`
       - 1 transaksi dispenser `PARKED` paling awal hari ini: `SELECT ... FROM parking_transactions WHERE entry_source = 'DISPENSER' AND status = 'PARKED' AND entry_time >= ? AND entry_time < ? ORDER BY entry_time ASC LIMIT 1` (menggunakan tanggal hari ini `YYYY-MM-DD`).
    4. Hitung `baseRate = vehicle.flat_rate`, `fineAmount = body.apply_fine ? lostTicketFine : 0`, `totalAmount = baseRate + fineAmount`, `nowIso = new Date().toISOString()`, `billingMonth = nowIso.slice(0, 7)`.
    5. Siapkan statement transaksi & statement audit untuk dijalankan secara atomik dalam 1 `env.DB.batch`:
       - **Jika ditemukan 1 karcis dispenser `PARKED` tertua hari ini (`matchedTx`):**
         * `UPDATE parking_transactions SET plate_number = ?, vehicle_type_id = ?, status = 'COMPLETED', payment_method = ?, amount = ?, exit_time = ?, exit_shift_id = ?, is_vip = 0, vip_reason = NULL WHERE id = ? AND status = 'PARKED'`.
         * Gunakan `txId = matchedTx.id`, `ticketNumber = matchedTx.ticket_number`, `entryTime = matchedTx.entry_time`, `txBillingMonth = matchedTx.billing_month`.
       - **Jika tidak ditemukan (misal dispenser ikut offline):**
         * Bangun `ticket_number` bertanda prefix perangkat keluar (validasi `body.device_prefix` `/^[1-9][1-9]$/` atau fallback `'99'` + 4 digit urut hari ini yang unik berdasarkan `MAX(ticket_number)` hari ini untuk prefix tersebut, atau gunakan suffix 4 digit aman).
         * `INSERT INTO parking_transactions (id, ticket_number, plate_number, vehicle_type_id, entry_source, entry_time, exit_time, entry_shift_id, exit_shift_id, status, payment_method, amount, is_vip, vip_reason, billing_month, created_at) VALUES (?, ?, ?, ?, 'DISPENSER', ?, ?, ?, ?, 'COMPLETED', ?, ?, 0, NULL, ?, ?)`.
         * Gunakan `txId = body.id`, `entryTime = nowIso`, `txBillingMonth = billingMonth`.
       - **Audit atomik `exception_audit_logs`:**
         * `INSERT OR IGNORE INTO exception_audit_logs (..., action_type, reason_category, reason_notes, ..., normal_rate, ...)` dengan `action_type = 'LOST_TICKET'`, `plate_number = cleanPlate`, `vehicle_type_name = vehicle.name`, `normal_rate = totalAmount`, `reason_category = 'Karcis Hilang (Verifikasi STNK)'`, `reason_notes = ownerNoteWithFineInfo` (cantumkan `owner_note` plus keterangan denda bila `apply_fine`), `review_status = isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW'`.
    6. Jika cabang `UPDATE` menghasilkan `meta.changes === 0`, kembalikan `409 Conflict`.
    7. Hitung ulang live shift totals (`computeLiveShiftTotals`) & perbarui tabel `shifts` bila berubah, lalu kembalikan `200` dengan `LostTicketResponse`.
    AVOID: Mengembalikan `200` tanpa menyimpan baris `exception_audit_logs` because setiap karcis hilang wajib tercatat atomik di log audit.
  </action>
  <verify>npm run typecheck:functions</verify>
  <done>`functions/api/parking/lost-ticket.ts` menutup karcis dispenser `PARKED` tertua hari ini (atau insert baru), menghitung `flat_rate + denda`, mencatat audit `LOST_TICKET` secara atomik, dan memperbarui shift.</done>
</task>

<task type="auto">
  <name>Buat endpoint POST /api/parking/bulk-cancel-dispenser dan perluas ringkasan GET /api/audit/exceptions</name>
  <files>functions/api/parking/bulk-cancel-dispenser.ts, functions/api/audit/exceptions.ts</files>
  <action>
    1. Buat `functions/api/parking/bulk-cancel-dispenser.ts` (`onRequestPost`):
       - Autentikasi RBAC ketat: `requireRoles(context, ['ADMIN', 'PENGAWAS'])` (Petugas otomatis ditolak `403`).
       - Validasi payload `BulkCancelDispenserPayload`:
         * `transaction_ids`: array string non-kosong, deduplikasi dengan `Set`, maksimal 50 ID per request (tolak `400` jika kosong atau > 50).
         * `reason_notes`: string wajib tidak kosong (trim minimal 3 karakter, misal `"Pencetan iseng dispenser >24 jam"`).
       - Preload transaksi target dalam 1 query `SELECT pt.id, pt.ticket_number, pt.plate_number, pt.entry_source, pt.status, pt.entry_shift_id, pt.billing_month, vt.name AS vehicle_name, COALESCE(vt.flat_rate, 0) AS flat_rate FROM parking_transactions pt LEFT JOIN vehicle_types vt ON vt.id = pt.vehicle_type_id WHERE pt.id IN (...)`.
       - Filter hanya transaksi dengan `status === 'PARKED'` dan `entry_source === 'DISPENSER'`; sisanya masukkan ke `skipped_ids`.
       - Untuk setiap transaksi valid, susun pasangan statement atomik (`UPDATE parking_transactions SET status = 'CANCELLED', amount = 0, cancel_reason = ?, cancelled_by = ?, cancelled_at = ? WHERE id = ? AND status = 'PARKED' AND entry_source = 'DISPENSER'` + `INSERT OR IGNORE INTO exception_audit_logs` dengan `action_type = 'CANCELLED'`, `reason_category = 'Karcis Dispenser Iseng'`, `reason_notes = cleanReason`, `review_status = 'APPROVED'`, `reviewed_by = auth.user.id`, `reviewed_by_name = auth.user.full_name`, `reviewed_at = nowIso`).
       - Jalankan dalam `env.DB.batch` (chunk aman <= 35 statement jika perlu) dan kembalikan `{ cancelled_count, cancelled_ids, skipped_ids }`.
    2. Perbarui `functions/api/audit/exceptions.ts`:
       - Tambahkan 4 kolom agregasi pada `summarySql` yang sudah ada (tetap 1 query yang sama, 0 extra row reads):
         * `COALESCE(SUM(CASE WHEN action_type = 'LOST_TICKET' THEN 1 ELSE 0 END), 0) AS lost_ticket_count`
         * `COALESCE(SUM(CASE WHEN action_type = 'LOST_TICKET' THEN normal_rate ELSE 0 END), 0) AS lost_ticket_amount`
         * `COALESCE(SUM(CASE WHEN action_type = 'DOWNGRADE' THEN 1 ELSE 0 END), 0) AS downgrade_count`
         * `COALESCE(SUM(CASE WHEN action_type = 'DOWNGRADE' THEN normal_rate ELSE 0 END), 0) AS downgrade_amount`
       - Kembalikan keempat field tersebut di objek `summary`.
    AVOID: Mengizinkan `bulk-cancel-dispenser` membatalkan karcis `STAFF` atau karcis `COMPLETED` because endpoint ini khusus membersihkan karcis dispenser `PARKED` hasil pencetan iseng.
  </action>
  <verify>npm run typecheck:functions</verify>
  <done>`bulk-cancel-dispenser.ts` hanya menerima `PENGAWAS`/`ADMIN`, membatalkan karcis dispenser `PARKED` secara atomik dengan audit `APPROVED`, dan `audit/exceptions.ts` mengembalikan ringkasan lengkap 4 kategori.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run typecheck:functions` lulus tanpa error
- [ ] Ketiga endpoint baru (`exit-offline-claim.ts`, `lost-ticket.ts`, `bulk-cancel-dispenser.ts`) ada di `functions/api/parking/` dengan validasi RBAC & payload ketat
- [ ] `GET /api/audit/exceptions` mengembalikan `lost_ticket_count`, `lost_ticket_amount`, `downgrade_count`, dan `downgrade_amount` dalam 1 query agregasi
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
