---
phase: 15
plan: 1
wave: 1
depends_on: []
files_modified:
  - src/types/domain.ts
  - src/lib/api.ts
  - functions/api/parking/exit.ts
  - functions/api/sync/batch.ts
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Karcis Dispenser Opsi A (vehicle_type_id NULL) wajib menerima vehicle_type_id valid saat keluar dan menyimpan tarif flat + vehicle_type_id sebelum status menjadi COMPLETED"
    - "Perubahan kategori kendaraan ke tarif lebih tinggi (upgrade) langsung diizinkan dan memperbarui vehicle_type_id serta amount"
    - "Perubahan kategori kendaraan ke tarif lebih rendah (downgrade) ditolak HTTP 400 jika downgrade_reason kosong, dan jika terisi akan mencatat 1 baris ke exception_audit_logs dengan action_type = 'DOWNGRADE' dan normal_rate = selisih tarif"
    - "POST /api/parking/exit tetap mengunci update dengan WHERE id = ? AND status = 'PARKED' untuk anti-double exit"
    - "POST /api/sync/batch mendukung vehicle_type_id & downgrade_reason pada PARKING_EXIT serta aksi offline baru OFFLINE_CLAIM secara idempoten"
  artifacts:
    - "src/types/domain.ts mendefinisikan payload ketat Hybrid Exit, OfflineClaim, LostTicket, BulkCancelDispenser, dan memperluas SyncQueueItem ('OFFLINE_CLAIM') tanpa any"
    - "src/lib/api.ts menyediakan api.parking.exitOfflineClaim, api.parking.lostTicket, dan api.parking.bulkCancelDispenser"
    - "functions/api/parking/exit.ts menangani Opsi A, upgrade tarif, dan anti-downgrade + audit atomik"
    - "functions/api/sync/batch.ts memproses PARKING_EXIT hybrid dan OFFLINE_CLAIM secara idempoten"
  key_links:
    - "Payload EXIT & OFFLINE_CLAIM selaras antara src/types/domain.ts, src/lib/api.ts, functions/api/parking/exit.ts, dan functions/api/sync/batch.ts"
---

# Plan 15.1: Tipe Domain Hybrid Exit, Client API & Pembaruan Backend `exit` + `sync/batch`

<objective>
Menetapkan kontrak TypeScript ketat untuk seluruh fitur Pos Keluar Hybrid (penentuan kategori Opsi A, upgrade/anti-downgrade, klaim dispenser offline, karcis hilang + denda, serta bulk cancel iseng) dan memperbarui endpoint inti `POST /api/parking/exit` beserta `POST /api/sync/batch`.

Purpose: Memastikan setiap transaksi `COMPLETED` selalu memiliki `vehicle_type_id` yang valid dan `amount` sesuai tarif agar Dashboard Laporan & `monthly_summaries` tetap 100% akurat tanpa perubahan query, sekaligus melindungi dari kebocoran *downgrade* dan mendukung operasional offline penuh.
Output: Pembaruan `src/types/domain.ts`, `src/lib/api.ts`, `functions/api/parking/exit.ts`, dan `functions/api/sync/batch.ts`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- migrations/0008_hybrid_dispenser_support.sql
- src/types/domain.ts
- src/lib/api.ts
- functions/api/parking/exit.ts
- functions/api/sync/batch.ts
</context>

<tasks>

<task type="auto">
  <name>Perluas tipe domain ketat dan client API untuk Pos Keluar Hybrid</name>
  <files>src/types/domain.ts, src/lib/api.ts</files>
  <action>
    1. Di `src/types/domain.ts`:
       - Tambahkan properti opsional `vehicle_type_id?: number` dan `downgrade_reason?: string` pada `ParkingExitPayload` dan `ParkingExitSyncPayload`.
       - Tambahkan `'OFFLINE_CLAIM'` ke union `SyncOperationType`.
       - Definisikan interface ketat:
         * `OfflineClaimPayload`: `{ id: string; ticket_number: string; vehicle_type_id: number; payment_method: PaymentMethod; vip_reason?: string; exit_shift_id: ShiftId; entry_time_estimate?: string; }`
         * `OfflineClaimSyncPayload`: `{ id: string; ticket_number: string; vehicle_type_id: number; payment_method: PaymentMethod; vip_reason?: string; exit_shift_id: ShiftId; entry_time_estimate?: string; exit_time: string; }`
         * `LostTicketPayload`: `{ id: string; plate_number: string; owner_note: string; vehicle_type_id: number; payment_method: 'CASH' | 'QRIS'; apply_fine: boolean; exit_shift_id: ShiftId; device_prefix?: string; }`
         * `LostTicketResponse`: `{ transaction: ParkingTransaction; audit_log: ExceptionAuditLogItem; activeShift: ShiftRecord | null; base_rate: number; fine_amount: number; matched_dispenser_ticket: boolean; }`
         * `BulkCancelDispenserPayload`: `{ transaction_ids: string[]; reason_notes: string; }`
         * `BulkCancelDispenserResponse`: `{ cancelled_count: number; cancelled_ids: string[]; skipped_ids: string[]; }`
       - Tambahkan varian `{ localId?: number; idempotencyKey: string; operation: 'OFFLINE_CLAIM'; payload: OfflineClaimSyncPayload; createdAt: string; }` pada union `SyncQueueItem`.
       - Tambahkan field opsional/terukur pada `ExceptionAuditSummary`: `lost_ticket_count?: number`, `lost_ticket_amount?: number`, `downgrade_count?: number`, `downgrade_amount?: number` agar kompatibel ke belakang sekaligus mendukung ringkasan audit lengkap.
    2. Di `src/lib/api.ts`:
       - Tambahkan method di `api.parking`:
         * `exitOfflineClaim(payload: OfflineClaimPayload): Promise<{ transaction: ParkingTransaction; activeShift: ShiftRecord | null }>` -> `POST /api/parking/exit-offline-claim`
         * `lostTicket(payload: LostTicketPayload): Promise<LostTicketResponse>` -> `POST /api/parking/lost-ticket`
         * `bulkCancelDispenser(payload: BulkCancelDispenserPayload): Promise<BulkCancelDispenserResponse>` -> `POST /api/parking/bulk-cancel-dispenser`
    AVOID: Menggunakan tipe `any` atau mengizinkan `payment_method: 'VIP'` pada `LostTicketPayload` because karcis hilang hanya boleh `CASH` atau `QRIS` sesuai aturan akuntabilitas.
  </action>
  <verify>npm run typecheck</verify>
  <done>Seluruh tipe baru dan method client di `src/types/domain.ts` dan `src/lib/api.ts` terkompilasi bersih dengan `npm run typecheck` tanpa error dan tanpa `any`.</done>
</task>

<task type="auto">
  <name>Perbarui POST /api/parking/exit untuk Dispenser Opsi A, Upgrade, & Anti-Downgrade</name>
  <files>functions/api/parking/exit.ts</files>
  <action>
    Perbarui `onRequestPost` di `functions/api/parking/exit.ts`:
    1. Ekstrak parameter opsional baru: `requestedVehicleTypeId` (`typeof body.vehicle_type_id === 'number' && Number.isInteger(body.vehicle_type_id) && body.vehicle_type_id > 0 ? body.vehicle_type_id : null`) dan `downgradeReason` (`typeof body.downgrade_reason === 'string' ? body.downgrade_reason.trim() : ''`).
    2. Setelah memuat transaksi `existing` (`status === 'PARKED'`):
       - **Kasus Dispenser Opsi A (`existing.vehicle_type_id === null`):**
         * Wajib menerima `requestedVehicleTypeId` yang valid; jika kosong kembalikan `400` (*"Jenis kendaraan wajib dipilih untuk karcis dispenser umum."*).
         * Query `SELECT id, name, flat_rate, shortcut_key FROM vehicle_types WHERE id = ? LIMIT 1`; jika tidak ditemukan kembalikan `400`.
         * Gunakan `vehicle_type_id`, `vehicle_name`, `flat_rate`, dan `shortcut_key` dari hasil query tersebut.
       - **Kasus Karcis Sudah Memiliki Kategori (`existing.vehicle_type_id !== null`):**
         * Jika `requestedVehicleTypeId !== null && requestedVehicleTypeId !== existing.vehicle_type_id`:
           - Query target kategori dari `vehicle_types WHERE id = ? LIMIT 1`; jika tidak ada kembalikan `400`.
           - Bandingkan `targetVehicle.flat_rate` terhadap `existing.flat_rate`:
             * Jika `targetVehicle.flat_rate > existing.flat_rate` (**Upgrade**): izinkan langsung tanpa alasan wajib; perbarui `finalVehicleTypeId`, `finalVehicleName`, `finalFlatRate`, `finalShortcutKey`.
             * Jika `targetVehicle.flat_rate < existing.flat_rate` (**Downgrade**): wajib isi `downgradeReason` (minimal 3 karakter setelah trim); jika kosong kembalikan `400` (*"Alasan penurunan kategori kendaraan wajib diisi."*). Hitung `rateDiff = existing.flat_rate - targetVehicle.flat_rate`, perbarui kategori & tarif ke target, dan tandai `isDowngrade = true` dengan menyimpan `oldVehicleName = existing.vehicle_name ?? '-'`.
             * Jika tarif sama: izinkan langsung dan perbarui kategori.
    3. Perbarui query `UPDATE parking_transactions` agar turut menyimpan `vehicle_type_id = ?` serta tetap mengunci dengan `WHERE id = ? AND status = 'PARKED'`.
       - `finalAmount = paymentMethod === 'VIP' ? 0 : finalFlatRate`.
    4. Pada `batchFollowUps`:
       - Jika `paymentMethod === 'VIP'`: tetap catat baris `VIP` ke `exception_audit_logs` dengan `vehicle_type_name = finalVehicleName` dan `normal_rate = finalFlatRate` (tambahkan info downgrade di `reason_notes` bila juga terjadi downgrade karena `transaction_id` bersifat `UNIQUE` di `exception_audit_logs`).
       - Else jika `isDowngrade`: catat 1 baris ke `exception_audit_logs` dengan `action_type = 'DOWNGRADE'`, `vehicle_type_name = `${oldVehicleName} -> ${finalVehicleName}``, `normal_rate = rateDiff`, `reason_category = 'Penurunan Kategori Kendaraan'`, `reason_notes = downgradeReason`, `review_status = isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW'`.
    5. Kembalikan `transaction` lengkap dengan `vehicle_type_id`, `vehicle_name`, `flat_rate`, `shortcut_key`, dan `amount` terbaru.
    AVOID: Membiarkan transaksi `COMPLETED` tersimpan dengan `vehicle_type_id = NULL` atau melepas klausa `WHERE id = ? AND status = 'PARKED'` because itu merusak agregasi Dashboard/Rollup dan membuka celah double-exit.
  </action>
  <verify>npm run typecheck:functions</verify>
  <done>`functions/api/parking/exit.ts` menangani Dispenser Opsi A, upgrade tarif, dan anti-downgrade + audit `DOWNGRADE` dengan tetap menjaga atomic lock `WHERE id = ? AND status = 'PARKED'`.</done>
</task>

<task type="auto">
  <name>Perbarui POST /api/sync/batch untuk PARKING_EXIT hybrid dan aksi OFFLINE_CLAIM</name>
  <files>functions/api/sync/batch.ts</files>
  <action>
    Perbarui `functions/api/sync/batch.ts`:
    1. Di tahap preload (batch 1):
       - Tambahkan kolom `pt.vehicle_type_id` pada `txCheckStmts` (dan `PreloadedTx`) serta `vehicle_type_id` pada `PendingEntryMeta` agar kita tahu apakah transaksi sebelumnya `NULL` (Opsi A) atau sudah berkategori.
       - Kumpulkan juga `ticket_number` & tanggal hari itu dari item ber-operasi `'OFFLINE_CLAIM'` (plus numeric `exit_shift_id` ke `shiftIdSet`) dan preload status karcis hari ini di D1 (`SELECT id, ticket_number, substr(entry_time, 1, 10) AS entry_date, status, entry_shift_id, billing_month, plate_number, vehicle_type_id FROM parking_transactions WHERE ... AND ticket_number IN (...)`) dalam batch preload yang sama (tetap 1 round-trip preload).
    2. Di blok `rawItem.operation === 'PARKING_EXIT'`:
       - Cek `payload.vehicle_type_id` dan `payload.downgrade_reason`.
       - Jika `prevVehicleTypeId === null`: wajib ada `payload.vehicle_type_id` yang valid di `vehicleInfoMap`; jika tidak ada, masukkan ke `failed`.
       - Jika `payload.vehicle_type_id` diberikan dan berbeda dari `prevVehicleTypeId`:
         * Ambil target dari `vehicleInfoMap`; jika tarif target < tarif lama (`prevFlatRate`), validasi `downgrade_reason` tidak kosong (jika kosong -> `failed`), dan tambahkan statement `INSERT OR IGNORE INTO exception_audit_logs` dengan `action_type = 'DOWNGRADE'` dan `normal_rate = prevFlatRate - target.flat_rate` (kecuali jika `VIP`, gabungkan keterangan di `reason_notes` pada log `VIP`).
       - Perbarui `UPDATE parking_transactions SET vehicle_type_id = ?, status = 'COMPLETED', ... WHERE id = ? AND status = 'PARKED'`.
    3. Tambahkan blok `rawItem.operation === 'OFFLINE_CLAIM'`:
       - Validasi `UUID_V4_REGEX.test(payload.id)`, `ticket_number` cocok `/^[1-9][1-9]\d{4}$/`, `vehicle_type_id` ada di `vehicleInfoMap`, `isValidPaymentMethod(payload.payment_method)`, serta `vip_reason` wajib jika `VIP`.
       - Resolve `resolvedExitShiftId = resolveShiftNumericId(payload.exit_shift_id)`. Jika undefined -> `failed`.
       - Cek hasil preload berdasarkan `ticket_number` pada tanggal `entryDate` (dari `entry_time_estimate || exit_time`):
         * Jika sudah ada baris di D1 berstatus `COMPLETED`: masukkan ke `skippedAlreadyCompleted` & `syncedKeys`, lanjutkan.
         * Jika sudah ada baris di D1 berstatus `PARKED`: tambahkan `UPDATE parking_transactions SET vehicle_type_id = ?, status = 'COMPLETED', exit_time = ?, exit_shift_id = ?, payment_method = ?, amount = ?, is_vip = ?, vip_reason = ? WHERE id = ? AND status = 'PARKED'` (serta log `VIP` bila `VIP`).
         * Jika belum ada di D1: tambahkan `INSERT OR IGNORE INTO parking_transactions (id, ticket_number, plate_number, vehicle_type_id, entry_source, entry_time, exit_time, entry_shift_id, exit_shift_id, status, payment_method, amount, is_vip, vip_reason, billing_month, created_at) VALUES (?, ?, NULL, ?, 'DISPENSER', ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?)` (serta log `VIP` bila `VIP`) dan tandai `completedTicketDateSet.add(`${ticketNumber}|${entryDate}`)` agar `PARKING_ENTRY` dispenser terlambat dalam batch yang sama ikut terskip aman!
    AVOID: Melakukan query D1 per-item di dalam loop `for (const rawItem of items)` because itu melanggar pola batch-preload hemat Cloudflare D1.
  </action>
  <verify>npm run typecheck:functions && npm run typecheck</verify>
  <done>`functions/api/sync/batch.ts` terkompilasi tanpa error, memproses `PARKING_EXIT` hybrid (Opsi A + anti-downgrade) dan `OFFLINE_CLAIM` secara idempoten dalam pola batch preload hemat D1.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run typecheck` dan `npm run typecheck:functions` lulus tanpa error (0 tipe `any`)
- [ ] `POST /api/parking/exit` menolak Opsi A tanpa `vehicle_type_id` (`400`) dan menolak downgrade tanpa `downgrade_reason` (`400`)
- [ ] `POST /api/sync/batch` mendukung `PARKING_EXIT` hybrid dan `OFFLINE_CLAIM` tanpa N+1 query
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
