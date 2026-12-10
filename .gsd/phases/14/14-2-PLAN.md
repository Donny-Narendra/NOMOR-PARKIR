---
phase: 14
plan: 2
wave: 2
depends_on: ["14.1"]
files_modified:
  - functions/api/parking/entry.ts
  - functions/api/parking/active.ts
  - functions/api/parking/exit.ts
  - functions/api/parking/cancel.ts
  - functions/api/reports/dashboard.ts
  - functions/api/audit/exceptions.ts
  - functions/api/sync/batch.ts
  - functions/api/master/settings.ts
autonomous: true
user_setup: []

must_haves:
  truths:
    - "POST /api/parking/entry dengan entry_source='DISPENSER' menerima plate_number=null & vehicle_type_id=null (Opsi A) maupun vehicle_type_id valid (Opsi B) dan menyimpan nomor karcis 6 digit murni."
    - "POST /api/parking/entry dengan entry_source='STAFF' (atau default tanpa entry_source) tetap menolak 400 Bad Request jika plate_number atau vehicle_type_id kosong."
    - "POST /api/sync/batch mendukung item PARKING_ENTRY dari dispenser (plate_number null, vehicle_type_id null/number) dan menerapkan Anti-Duplikat Klaim Offline (skipped_already_claimed) jika ticket_number di hari yang sama sudah berstatus COMPLETED."
    - "GET /api/parking/active, exit.ts, cancel.ts, dan reports/dashboard.ts memakai LEFT JOIN vehicle_types sehingga karcis Dispenser Opsi A (vehicle_type_id NULL) tidak hilang dari kueri."
    - "GET /api/master/settings (semua role) mengembalikan { lost_ticket_fine: number } dan PUT /api/master/settings (khusus ADMIN) memperbarui app_settings dengan dirty-check upsert hemat write D1."
  artifacts:
    - "functions/api/parking/entry.ts"
    - "functions/api/sync/batch.ts"
    - "functions/api/master/settings.ts"
  key_links:
    - "functions/api/parking/entry.ts & functions/api/sync/batch.ts menulis kolom entry_source ke tabel parking_transactions hasil migrasi 0008."
    - "functions/api/master/settings.ts membaca dan menulis key 'lost_ticket_fine' pada tabel app_settings."
---

# Plan 14.2: Backend API Masuk Hybrid, Idempotent Sync & Pengaturan Denda D1

<objective>
Memperbarui seluruh Cloudflare Pages Functions di `/functions/api/` agar mendukung alur masuk hybrid (`STAFF` & `DISPENSER` Opsi A/B), sinkronisasi offline idempoten dengan proteksi anti-duplikat klaim (`skipped_already_claimed`), query `LEFT JOIN vehicle_types` agar karcis Dispenser Opsi A tetap terlihat di semua endpoint, serta endpoint pengaturan global denda karcis hilang (`GET/PUT /api/master/settings`).

Purpose: Memastikan backend D1 100% kompatibel dengan transaksi Dispenser (online & offline) maupun transaksi Petugas lama dengan efisiensi kuota Cloudflare D1 (batched preload, dirty-check upsert, 0 query redundant).
Output: Endpoint `/api/parking/entry`, `/api/sync/batch`, `/api/master/settings`, serta pembaruan `LEFT JOIN` & audit filter yang lulus `npm run typecheck:functions` dan uji `curl` D1 lokal.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `.agents/skills/cloudflare-d1-efficiency/SKILL.md`
- `src/types/domain.ts`
- `functions/api/parking/entry.ts`
- `functions/api/parking/active.ts`
- `functions/api/parking/exit.ts`
- `functions/api/parking/cancel.ts`
- `functions/api/reports/dashboard.ts`
- `functions/api/audit/exceptions.ts`
- `functions/api/sync/batch.ts`
- `functions/api/_lib/auth-middleware.ts`
</context>

<tasks>

<task type="auto">
  <name>Perbarui POST /api/parking/entry hybrid dan LEFT JOIN vehicle_types di API terkait</name>
  <files>
    functions/api/parking/entry.ts
    functions/api/parking/active.ts
    functions/api/parking/exit.ts
    functions/api/parking/cancel.ts
    functions/api/reports/dashboard.ts
    functions/api/audit/exceptions.ts
  </files>
  <action>
    1. **Perbarui `functions/api/parking/entry.ts`**:
       - Parse `entry_source`: terima `'STAFF' | 'DISPENSER'` (default `'STAFF'` jika tidak dikirim). Jika nilai lain dikirim, return `400 Bad Request` (`entry_source harus STAFF atau DISPENSER.`).
       - Jika `entrySource === 'STAFF'`:
         - Wajib validasi `plate_number` (2–20 karakter uppercase) dan `vehicle_type_id` (bilangan bulat positif aktif di `vehicle_types`) persis seperti sistem lama -> tolak `400` jika kosong/tidak valid.
       - Jika `entrySource === 'DISPENSER'`:
         - `plate_number` boleh `null` / `undefined` / string kosong (normalisasi ke `null` jika kosong, atau uppercase trim jika diisi maksimal 20 karakter).
         - `vehicle_type_id` boleh `null` / `undefined` (Opsi A: 1 Tombol Umum -> `amount = 0`, `vehicle_name = null`, `flat_rate = 0`, `shortcut_key = null`) ATAU integer positif yang valid & aktif di `vehicle_types` (Opsi B: Jalur Terpisah Terkunci -> query 1 row `vehicle_types`, tolak `400` jika ID tidak ditemukan/nonaktif).
       - Tetap cek `openShift` (`SELECT id FROM shifts WHERE user_id = ? AND status = 'OPEN' ORDER BY id DESC LIMIT 1`), generate nomor karcis 6 digit murni berdasarkan `device_prefix` (`11`–`99`), dan simpan kolom `entry_source` di `INSERT INTO parking_transactions (..., entry_source, ...)`.
       - Kembalikan HTTP `201` (2xx OK) berisi `{ transaction }` lengkap dengan `entry_source`, `plate_number` (`string | null`), `vehicle_type_id` (`number | null`), `vehicle_name` (`string | null`), `flat_rate` (`number`), `shortcut_key` (`string | null`).

    2. **Ubah `INNER JOIN vehicle_types` -> `LEFT JOIN vehicle_types` dan tambahkan `pt.entry_source`**:
       - `functions/api/parking/active.ts`: ganti `INNER JOIN vehicle_types vt` menjadi `LEFT JOIN vehicle_types vt`, tambahkan `pt.entry_source`, dan gunakan `COALESCE(vt.flat_rate, 0) AS flat_rate`.
       - `functions/api/parking/exit.ts`: ganti `INNER JOIN vehicle_types vt` menjadi `LEFT JOIN vehicle_types vt`, tambahkan `pt.entry_source`, `COALESCE(vt.flat_rate, pt.amount, 0) AS flat_rate`, serta coalesce `existing.plate_number ?? '-'` dan `existing.vehicle_name ?? 'Ditentukan di Keluar'` saat mencatat `exception_audit_logs` VIP.
       - `functions/api/parking/cancel.ts`: ganti `INNER JOIN vehicle_types vt` menjadi `LEFT JOIN vehicle_types vt`, tambahkan `pt.entry_source`, `COALESCE(vt.flat_rate, 0) AS flat_rate`, serta coalesce `existing.plate_number ?? '-'` dan `existing.vehicle_name ?? 'Ditentukan di Keluar'` saat insert `exception_audit_logs`.
       - `functions/api/reports/dashboard.ts`: ganti `INNER JOIN vehicle_types vt` pada `txStmt` (baris ~194) menjadi `LEFT JOIN vehicle_types vt`, tambahkan `pt.entry_source` dan `COALESCE(vt.flat_rate, pt.amount, 0) AS flat_rate`.

    3. **Perbarui `functions/api/audit/exceptions.ts`**:
       - Perluas `isActionType` agar menerima `'CANCELLED' | 'VIP' | 'LOST_TICKET' | 'DOWNGRADE'` dan perbarui pesan error validasi 400.

    AVOID: Meninggalkan `INNER JOIN vehicle_types` di `active.ts`, `exit.ts`, `cancel.ts`, atau `dashboard.ts` karena transaksi Dispenser Opsi A (`vehicle_type_id IS NULL`) akan hilang tanpa error.
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    `POST /api/parking/entry` mendukung mode `STAFF` dan `DISPENSER` (Opsi A & B), seluruh query `parking_transactions` memakai `LEFT JOIN vehicle_types`, dan `npm run typecheck:functions` lulus.
  </done>
</task>

<task type="auto">
  <name>Perbarui POST /api/sync/batch untuk Dispenser Hybrid & Anti-Duplikat Klaim Offline</name>
  <files>
    functions/api/sync/batch.ts
  </files>
  <action>
    Perbarui `functions/api/sync/batch.ts` dengan tetap menjaga efisiensi D1 (`DB.batch` preloading + chunking `<= 35` statement):
    1. Tambahkan array hasil `skippedAlreadyClaimed: string[] = []` dan sertakan `skipped_already_claimed: skippedAlreadyClaimed` pada semua response `200` (termasuk saat `body.items.length === 0`).
    2. Ubah query `txCheckStmts` dari `INNER JOIN vehicle_types vt` menjadi `LEFT JOIN vehicle_types vt` + `COALESCE(vt.flat_rate, 0) AS flat_rate` dan `pt.entry_source`.
    3. **Preload Anti-Duplikat Klaim Offline (batched, bukan N+1 loop!)**:
       - Kumpulkan seluruh `ticket_number` unik dari item `PARKING_ENTRY` yang memiliki `entry_source === 'DISPENSER'` beserta rentang tanggal masuknya (`YYYY-MM-DD` dari `payload.entry_time`).
       - Tambahkan query preload ke `preloadResults` (dalam `DB.batch` yang sama, di-chunk per 90 parameter) untuk mencari baris `parking_transactions` yang sudah berstatus `'COMPLETED'` dengan `ticket_number IN (...)`:
         `SELECT ticket_number, substr(entry_time, 1, 10) AS entry_date FROM parking_transactions WHERE status = 'COMPLETED' AND ticket_number IN (...)`
       - Simpan pasangan `"${ticket_number}|${entry_date}"` ke dalam `completedTicketDateSet: Set<string>`.
    4. **Pemrosesan `PARKING_ENTRY` Hybrid**:
       - Baca `entrySource: EntrySource = payload.entry_source === 'DISPENSER' ? 'DISPENSER' : 'STAFF'`.
       - Jika `entrySource === 'DISPENSER'`:
         - Hitung `entryDate = entryTime.slice(0, 10)`.
         - Cek `completedTicketDateSet.has(`${payload.ticket_number}|${entryDate}`)`:
           - Jika `true`: JANGAN insert baris `PARKED` baru! Masukkan `rawItem.idempotencyKey` ke `skippedAlreadyClaimed` dan `syncedKeys`, lalu `continue` agar `sync_queue` di klien langsung bersih.
         - Izinkan `payload.plate_number` berupa `null` / `''` (simpan `null`) dan `payload.vehicle_type_id` berupa `null` (Opsi A -> `flatRate = 0`, `vehicleName = 'Ditentukan di Keluar'`) atau integer valid dari `vehicleInfoMap` (Opsi B).
       - Jika `entrySource === 'STAFF'`:
         - Pertahankan validasi lama (`vehicleInfoMap.get(payload.vehicle_type_id)` wajib ada; `plate_number` wajib non-empty uppercase).
       - Sertakan kolom `entry_source` pada `INSERT OR IGNORE INTO parking_transactions (..., entry_source, ...)`.
    5. Pastikan penulisan audit `VIP` & `CANCEL` di `batch.ts` aman terhadap `plate_number: null` (`?? '-'`) dan `vehicle_name: null` (`?? 'Ditentukan di Keluar'`).

    AVOID: Menjalankan `SELECT` per item `PARKING_ENTRY` di dalam loop `for` (melanggar aturan Anti-N+1 Cloudflare D1). Selalu preload lewat `DB.batch()` sebelum loop.
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    `POST /api/sync/batch` memproses item `PARKING_ENTRY` dari dispenser Opsi A/B, memblokir duplikasi tiket yang sudah diklaim keluar via `skipped_already_claimed`, dan tetap memakai 1 preload `DB.batch()`.
  </done>
</task>

<task type="auto">
  <name>Buat endpoint GET dan PUT /api/master/settings untuk Denda Karcis Hilang</name>
  <files>
    functions/api/master/settings.ts
  </files>
  <action>
    Buat file `functions/api/master/settings.ts`:
    1. **`onRequestGet`**:
       - Proteksi dengan `requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS'])`.
       - Query 1 row by Primary Key:
         `SELECT value FROM app_settings WHERE key = 'lost_ticket_fine' LIMIT 1`
       - Parse ke integer non-negatif (`const parsed = Number.parseInt(row?.value ?? '0', 10); const lostTicketFine = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;`).
       - Return `jsonResponse<AppSettingsResponse>({ lost_ticket_fine: lostTicketFine }, 200)`.
    2. **`onRequestPut`**:
       - Proteksi khusus `ADMIN`: `requireRoles(context, ['ADMIN'])`.
       - Parse body JSON (`Partial<UpdateAppSettingsPayload>`). Validasi `typeof body.lost_ticket_fine === 'number' && Number.isFinite(body.lost_ticket_fine) && body.lost_ticket_fine >= 0 && body.lost_ticket_fine <= 10_000_000`. Jika tidak valid, return `400 Bad Request`.
       - Normalisasi `const fineValue = String(Math.trunc(body.lost_ticket_fine))`.
       - Gunakan true upsert hemat write D1 dengan dirty-check `WHERE`:
         ```sql
         INSERT INTO app_settings (key, value, updated_at)
         VALUES ('lost_ticket_fine', ?, datetime('now'))
         ON CONFLICT (key) DO UPDATE SET
           value = excluded.value,
           updated_at = datetime('now')
         WHERE app_settings.value != excluded.value
         ```
       - Return `jsonResponse<AppSettingsResponse>({ lost_ticket_fine: Math.trunc(body.lost_ticket_fine) }, 200)`.

    AVOID: Menggunakan `INSERT OR REPLACE` (menyebabkan 2x row write di SQLite/D1) atau mengizinkan role `PETUGAS`/`PENGAWAS` mengubah `lost_ticket_fine`.
  </action>
  <verify>
    npm run typecheck:functions
  </verify>
  <done>
    `GET /api/master/settings` (semua role) & `PUT /api/master/settings` (khusus `ADMIN`) terkompilasi bersih di `npm run typecheck:functions` dan menggunakan dirty-check upsert.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run typecheck:functions` exit code 0 dengan 0 tipe `any`
- [ ] Uji integrasi lokal (`wrangler pages dev dist` + `curl`):
  - `POST /api/parking/entry` dengan `entry_source: 'DISPENSER'`, `plate_number: null`, `vehicle_type_id: null` -> 2xx tersimpan dengan `ticket_number` 6 digit murni
  - `POST /api/parking/entry` dengan `entry_source: 'STAFF'` tanpa `plate_number` -> `400 Bad Request`
  - `GET /api/parking/active` menampilkan transaksi Dispenser Opsi A yang baru dibuat
  - `GET /api/master/settings` -> `200 { lost_ticket_fine: 0 }` dan `PUT /api/master/settings` (Admin) -> `200` terupdate (non-Admin -> `403`)
</verification>

<success_criteria>
- [ ] All 3 tasks verified
- [ ] All must-haves confirmed
</success_criteria>
