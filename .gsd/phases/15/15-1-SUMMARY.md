---
phase: 15
plan: 1
completed_at: 2026-12-10T16:43:00+07:00
duration_minutes: 7
---

# Summary: Plan 15.1 — Tipe Domain Hybrid Exit, Client API & Pembaruan Backend `exit` + `sync/batch`

## Results
- 3 tasks completed atomically with per-task commits
- All verification gates passed (`npm run typecheck`, `npm run typecheck:functions`, `npm run build`, zero `any` check, and live local D1 `wrangler pages dev` HTTP + SQL verification)
- 1 blocking TypeScript compilation deviation applied (`[Rule 3 - Blocking]`)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Perluas tipe domain ketat dan client API untuk Pos Keluar Hybrid | `6c71c72` | ✅ |
| 2 | Perbarui `POST /api/parking/exit` untuk Dispenser Opsi A, Upgrade, & Anti-Downgrade | `8a8ab1b` | ✅ |
| 3 | Perbarui `POST /api/sync/batch` untuk `PARKING_EXIT` hybrid dan aksi `OFFLINE_CLAIM` | `cc593f6` | ✅ |

## Deviations Applied
- **[Rule 3 - Blocking]** `src/hooks/useOfflineSync.ts`: Menambahkan `OFFLINE_CLAIM: 2` pada peta `OP_PRIORITY: Record<SyncOperationType, number>` (serta mengimpor `SyncOperationType` dari `../types/domain`). Penambahan varian `operation: 'OFFLINE_CLAIM'` pada `SyncQueueItem` di `src/types/domain.ts` memicu error kompilasi TS7053 pada `OP_PRIORITY[a.operation]` saat `npm run typecheck` dijalankan, sehingga perlu dilengkapi agar kompilasi TypeScript strict di sisi frontend lulus.

## Files Changed
- `src/types/domain.ts` — Memperluas `ParkingExitPayload` dan `ParkingExitSyncPayload` (`vehicle_type_id?`, `downgrade_reason?`), menambah `'OFFLINE_CLAIM'` pada `SyncOperationType` dan `SyncQueueItem`, mendefinisikan `OfflineClaimPayload`, `OfflineClaimSyncPayload`, `LostTicketPayload` (`'CASH' | 'QRIS'`), `LostTicketResponse`, `BulkCancelDispenserPayload`, `BulkCancelDispenserResponse`, serta field metrik opsional `lost_ticket_*` dan `downgrade_*` pada `ExceptionAuditSummary`.
- `src/lib/api.ts` — Menambahkan `api.parking.exitOfflineClaim`, `api.parking.lostTicket`, dan `api.parking.bulkCancelDispenser`.
- `src/hooks/useOfflineSync.ts` — *(Rule 3 blocking fix)* Memperluas `OP_PRIORITY` menjadi `Record<SyncOperationType, number>` dengan prioritas `OFFLINE_CLAIM: 2`.
- `functions/api/parking/exit.ts` — Menangani karcis Dispenser Opsi A (`vehicle_type_id === null` wajib pilih kategori valid atau HTTP `400`), upgrade tarif langsung, pengaman anti-downgrade (wajib `downgrade_reason` >= 3 karakter atau HTTP `400`), pencatatan atomik `DOWNGRADE` (atau info downgrade di log `VIP`) ke `exception_audit_logs`, serta tetap menjaga atomic lock `WHERE id = ? AND status = 'PARKED'`.
- `functions/api/sync/batch.ts` — Memperluas preload batch 1 untuk `pt.vehicle_type_id` dan status karcis `OFFLINE_CLAIM` hari berjalan, memproses `PARKING_EXIT` hybrid (Opsi A, upgrade, anti-downgrade + log `DOWNGRADE`), serta memproses `OFFLINE_CLAIM` secara idempoten (update jika `PARKED` di D1 atau `pendingDispenserByTicketDate`, skip `skipped_already_completed` jika `COMPLETED`, atau `INSERT OR IGNORE` dengan `entry_source = 'DISPENSER'` dan menandai `completedTicketDateSet` agar `PARKING_ENTRY` dispenser terlambat masuk `skipped_already_claimed`).

## Verification
- `npm run typecheck`: ✅ Passed (exit code 0, 0 errors)
- `npm run typecheck:functions`: ✅ Passed (exit code 0, 0 errors)
- `npm run build`: ✅ Passed (`tsc --noEmit && vite build`, exit code 0)
- `Select-String` `\bany\b` across modified files: ✅ 0 matches
- Live local D1 (`npx wrangler pages dev dist --port 8791`):
  - `POST /api/parking/entry` (Dispenser Opsi A, `vehicle_type_id: null`) -> HTTP `201` (`ticket_number: 550001`)
  - `POST /api/parking/exit` (Opsi A tanpa `vehicle_type_id`) -> HTTP `400`
  - `POST /api/parking/exit` (Opsi A dengan `vehicle_type_id: 2`) -> HTTP `200` (`vehicle_type_id: 2`, `amount: 5000`, `status: COMPLETED`)
  - `POST /api/parking/exit` ulang (double exit) -> HTTP `409`
  - `POST /api/parking/exit` (Upgrade `1 -> 2` tanpa alasan) -> HTTP `200` (`amount: 5000`)
  - `POST /api/parking/exit` (Downgrade `2 -> 1` tanpa `downgrade_reason`) -> HTTP `400`
  - `POST /api/parking/exit` (Downgrade `2 -> 1` dengan `downgrade_reason`) -> HTTP `200` (`amount: 3000`) + baris `DOWNGRADE` (`normal_rate: 2000`, `vehicle_type_name: "Mobil Pribadi -> Motor"`) di `exception_audit_logs`
  - `POST /api/sync/batch`: `PARKING_EXIT` Opsi A sukses; `PARKING_EXIT` downgrade tanpa alasan ditolak masuk `failed`; `PARKING_EXIT` downgrade dengan alasan sukses + log `DOWNGRADE`; `OFFLINE_CLAIM` `559903` sukses + `PARKING_ENTRY` terlambat `559903` masuk `skipped_already_claimed` (tidak ter-insert); `OFFLINE_CLAIM` duplikat `559903` masuk `skipped_already_completed`. Data uji D1 lokal dibersihkan kembali setelah verifikasi.
