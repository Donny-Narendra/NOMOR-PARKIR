---
phase: 9
plan: 2
wave: 2
depends_on:
  - "9.1"
files_modified:
  - src/types/domain.ts
  - functions/api/parking/exit.ts
  - functions/api/sync/batch.ts
  - functions/api/shifts/open.ts
  - functions/api/parking/entry.ts
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "POST /api/parking/exit mengunci UPDATE secara atomik dengan WHERE id = ? AND status = 'PARKED', memeriksa result.meta.changes, dan mengembalikan 409 Conflict 'Transaksi ini sudah diproses keluar sebelumnya' jika sudah COMPLETED tanpa menimpa payment_method, exit_time, atau exit_shift_id"
    - "POST /api/sync/batch memproses EXIT dengan WHERE id = ? AND status = 'PARKED'; jika changes === 0 karena sudah COMPLETED di server, item dicatat ke skipped_already_completed dan dianggap sukses (masuk syncedKeys) agar sync_queue tidak macet"
    - "POST /api/shifts/open memeriksa apakah user_id sudah punya shift OPEN; jika ya, mengembalikan 409 Conflict beserta data shift OPEN yang sedang aktif (activeShift) tanpa membuat shift ganda"
    - "POST /api/parking/entry menghasilkan ticket_number 6 digit angka murni (${devicePrefix}${0001..9999}, tanpa 'PK' dan tanpa '-') yang di-reset ke 0001 setiap pergantian tanggal untuk prefix perangkat tersebut"
  artifacts:
    - "src/types/domain.ts"
    - "functions/api/parking/exit.ts"
    - "functions/api/sync/batch.ts"
    - "functions/api/shifts/open.ts"
    - "functions/api/parking/entry.ts"
---

# Plan 9.2: Validasi Anti-Double Exit, Batch Sync Idempoten, Anti-Double Open Shift & 6-Digit Entry (Backend)

## Objective
Memperkuat endpoint operasional Cloudflare Pages Functions agar tahan terhadap race condition multi-perangkat (double exit, double open shift, batch sync offline keluar ganda) serta memperbarui generator nomor karcis online ke format 6 digit angka murni (`[1-9][1-9]` + `0001`–`9999`).

Purpose: Menjamin integritas keuangan shift (tidak ada pembayaran keluar ganda atau shift ganda per user) dan mencegah bentrok nomor karcis antar perangkat.
Output: Kontrak tipe ketat di `src/types/domain.ts` serta pembaruan `parking/exit.ts`, `sync/batch.ts`, `shifts/open.ts`, dan `parking/entry.ts`.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `functions/api/parking/exit.ts`
- `functions/api/sync/batch.ts`
- `functions/api/shifts/open.ts`
- `functions/api/parking/entry.ts`
- `functions/api/_lib/types.ts`

## Tasks

<task type="auto">
  <name>Update Strict Domain Types for Error Code, Conflict Shift, Sync Skipped, and Device Prefix</name>
  <files>
    src/types/domain.ts
  </files>
  <action>
    Perbarui `src/types/domain.ts` dengan TypeScript ketat (tanpa `any`):
    1. Pada `ParkingEntryPayload`, tambahkan opsional `device_prefix?: string;` agar klien dapat mengirim 2-digit prefix perangkat (`11`–`99`) ke `POST /api/parking/entry`.
    2. Pada `SyncBatchResponse`, tambahkan field `skipped_already_completed?: string[];` (berisi daftar `idempotencyKey` aksi `PARKING_EXIT` yang dilewati karena transaksi sudah berstatus `COMPLETED` di server).
    3. Pada `ApiErrorResponse`, tambahkan field opsional:
       ```ts
       export interface ApiErrorResponse {
         error: string;
         code?: string;
         activeShift?: ShiftRecord;
       }
       ```

    AVOID: Menggunakan tipe `any` atau memecah kompatibilitas mundur dengan consumer yang sudah membaca `syncedKeys` dan `failed`.
  </action>
  <verify>npm run typecheck && npm run typecheck:functions</verify>
  <done>`src/types/domain.ts` memuat `ParkingEntryPayload.device_prefix`, `SyncBatchResponse.skipped_already_completed`, dan `ApiErrorResponse.code` + `activeShift` tanpa error kompilasi.</done>
</task>

<task type="auto">
  <name>Harden POST /api/parking/exit and POST /api/sync/batch Against Double Exit</name>
  <files>
    functions/api/parking/exit.ts
    functions/api/sync/batch.ts
  </files>
  <action>
    1. Di `functions/api/parking/exit.ts`:
       - Jika `existing.status === 'COMPLETED'`, langsung kembalikan `errorResponse('Transaksi ini sudah diproses keluar sebelumnya', 409)`.
       - Jika `existing.status !== 'PARKED'`, kembalikan `errorResponse('Transaksi ini sudah diselesaikan atau dibatalkan.', 409)`.
       - Tangkap hasil eksekusi atomik:
         ```ts
         const updateResult = await context.env.DB.prepare(
           `UPDATE parking_transactions
            SET status = 'COMPLETED',
                exit_time = ?,
                exit_shift_id = ?,
                payment_method = ?,
                amount = ?,
                is_vip = ?,
                vip_reason = ?
            WHERE id = ? AND status = 'PARKED'`
         )
           .bind(...)
           .run();
         ```
       - Periksa `const changes = updateResult.meta?.changes ?? 0;`.
       - Jika `changes === 0`:
         - Cek ulang baris transaksi: `SELECT status FROM parking_transactions WHERE id = ? LIMIT 1`.
         - Jika `latest?.status === 'COMPLETED'`, kembalikan `errorResponse('Transaksi ini sudah diproses keluar sebelumnya', 409)` dan JANGAN menjalankan `computeLiveShiftTotals` / `UPDATE shifts`.
         - Jika tidak ditemukan atau status lain, kembalikan `409 Conflict` yang sesuai.
    2. Di `functions/api/sync/batch.ts`:
       - Siapkan array `const skippedAlreadyCompleted: string[] = [];`.
       - Saat memproses `PARKING_EXIT`:
         - Jika pada preload `existingTx?.status === 'COMPLETED'`: jangan gagalkan batch; push `rawItem.idempotencyKey` ke `skippedAlreadyCompleted` DAN `syncedKeys`, lalu `continue`.
         - Untuk statement `UPDATE parking_transactions ... WHERE id = ? AND status = 'PARKED'` yang dimasukkan ke `writeStatements`, simpan metadata mapping indeks statement ke `{ operation: 'PARKING_EXIT', idempotencyKey: rawItem.idempotencyKey, transactionId: payload.transaction_id }`.
       - Saat menjalankan `const batchResults = await context.env.DB.batch(batchChunk);`:
         - Untuk setiap statement `PARKING_EXIT` dalam chunk, periksa `result.meta?.changes ?? 0`.
         - Jika `changes === 0`: verifikasi status transaksi di D1 (`SELECT status FROM parking_transactions WHERE id = ? LIMIT 1`). Jika `'COMPLETED'`, catat `idempotencyKey` ke `skippedAlreadyCompleted` (dan tetap pertahankan di `syncedKeys` agar `sync_queue` lokal terhapus bersih dan tidak macet selamanya).
       - Kembalikan `jsonResponse({ syncedKeys, skipped_already_completed: skippedAlreadyCompleted, failed, activeShift: updatedActiveShift }, 200)`.

    AVOID: Menimpa `payment_method`, `exit_time`, atau `exit_shift_id` yang sudah tercatat, atau memindahkan item `skipped_already_completed` ke `failed` karena akan membuat `sync_queue` offline macet terus-menerus.
  </action>
  <verify>npm run typecheck:functions</verify>
  <done>`parking/exit.ts` mengecek `result.meta.changes === 0` -> `409 Conflict` tanpa menimpa data keluar sebelumnya, dan `sync/batch.ts` mencatat double-exit offline sebagai `skipped_already_completed` + sukses di `syncedKeys`.</done>
</task>

<task type="auto">
  <name>Harden POST /api/shifts/open and Upgrade POST /api/parking/entry to 6-Digit Numeric Ticket</name>
  <files>
    functions/api/shifts/open.ts
    functions/api/parking/entry.ts
  </files>
  <action>
    1. Di `functions/api/shifts/open.ts`:
       - Perbarui query pengecekan shift `OPEN` agar mengambil seluruh kolom `ShiftRecord` (join dengan `users u ON u.id = s.user_id`):
         ```sql
         SELECT s.id, s.user_id, u.full_name AS user_full_name, s.opened_at, s.closed_at,
                s.opening_cash, s.expected_cash, s.actual_cash, s.expected_qris,
                s.vip_count, s.status, s.verified_by, NULL AS verified_by_name, s.notes
         FROM shifts s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.user_id = ? AND s.status = 'OPEN'
         ORDER BY s.id DESC LIMIT 1
         ```
       - Jika `existingOpen` ditemukan, JANGAN membuat shift baru; kembalikan `409 Conflict` dengan body:
         `errorResponse('Anda masih memiliki shift berstatus OPEN yang belum ditutup.', 409, { activeShift: existingOpen })`.
    2. Di `functions/api/parking/entry.ts`:
       - Validasi `body.device_prefix` dengan regex `/^[1-9][1-9]$/`.
       - Jika `body.device_prefix` diberikan tetapi tidak cocok `/^[1-9][1-9]$/`, kembalikan `400 Bad Request` (`'Kode prefix perangkat harus 2 angka (11-99, tanpa angka 0).'`).
       - Jika `body.device_prefix` tidak dikirim (misal panggilan klien lama), gunakan default `'11'`.
       - Hitung nomor urut harian khusus untuk prefix perangkat & tanggal berjalan (`datePrefix`):
         ```sql
         SELECT MAX(CAST(SUBSTR(ticket_number, 3) AS INTEGER)) AS max_seq
         FROM parking_transactions
         WHERE entry_time >= ? AND entry_time <= ?
           AND length(ticket_number) = 6
           AND ticket_number LIKE ?
         ```
         dengan bind `(`${datePrefix}T00:00:00.000Z`, `${datePrefix}T23:59:59.999Z`, `${devicePrefix}%`)`.
       - Hitung `const nextSeq = Math.min(9999, (seqRow?.max_seq ?? 0) + 1);`.
       - Format nomor karcis wajib 6 digit angka murni:
         `const ticketNumber = `${devicePrefix}${String(nextSeq).padStart(4, '0')}`;`
         (Contoh: `110001`, `120001`, `990001` — tanpa huruf `PK` dan tanpa tanda `-`).

    AVOID: Menggunakan `PK-` atau tanda hubung `-` pada `ticketNumber`, atau menghitung urutan lintas perangkat secara global tanpa filter prefix karena akan menyulitkan isolasi nomor urut per perangkat saat online/offline.
  </action>
  <verify>npm run typecheck && npm run typecheck:functions</verify>
  <done>`shifts/open.ts` mengembalikan `409` beserta `activeShift` penuh, dan `parking/entry.ts` menghasilkan `ticket_number` 6 digit angka murni (`^[1-9][1-9][0-9]{4}$`) yang reset harian per prefix perangkat.</done>
</task>

## Verification
After all tasks, verify:
- [ ] `npm run typecheck` dan `npm run typecheck:functions` lulus tanpa error dan tanpa tipe `any`.
- [ ] `POST /api/parking/exit` mengembalikan `409 Conflict` saat dipanggil dua kali pada transaksi yang sama dan tidak mengubah `payment_method`/`exit_time`/`exit_shift_id`.
- [ ] `POST /api/sync/batch` mengembalikan `skipped_already_completed` dan tetap menyertakan `idempotencyKey` di `syncedKeys` untuk item EXIT yang sudah `COMPLETED`.
- [ ] `POST /api/shifts/open` mengembalikan `409` beserta `activeShift` ketika user sudah punya shift `OPEN`.
- [ ] `POST /api/parking/entry` mengembalikan `ticket_number` 6 digit angka murni (`110001`, `120001`, dst.).

## Success Criteria
- [ ] All tasks verified
- [ ] Must-haves confirmed
