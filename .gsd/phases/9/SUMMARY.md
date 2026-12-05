# Phase 9 Summary: Multi-Device Safeguards: Single-Session Login, Anti-Double Exit & 2-Digit Numeric Device Prefix

**Status:** Complete
**Executed:** 2026-12-05
**Plans Completed:** 9.1, 9.2, 9.3, 9.4

## Implemented Changes

### 1. Migrasi Database Cloudflare D1 (`migrations/`)
- Membuat [0004_add_active_session.sql](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/migrations/0004_add_active_session.sql) (`ALTER TABLE users ADD COLUMN active_session_id TEXT;`).
- Menerapkan migrasi ke D1 lokal (`npx wrangler d1 migrations apply nomor-parkir-db --local`) dan memverifikasi kolom `active_session_id` pada `PRAGMA table_info(users)`.

### 2. Single-Session Login & 1-Row PK Auth Middleware (`/functions/api/` & `src/`)
- [types.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/_lib/types.ts): Menambahkan `active_session_id` pada `UserRow` dan parameter opsional `extra` pada `errorResponse`.
- [jwt.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/_lib/jwt.ts): Menyertakan dan memvalidasi claim `sid` pada JWT `jose`.
- [auth-middleware.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/_lib/auth-middleware.ts): Menambahkan `authenticateRequest` dengan Primary Key lookup `SELECT active_session_id, is_active FROM users WHERE id = ?` (1 row read). Jika `is_active === 0` atau `active_session_id !== claims.sid`, mengembalikan HTTP `401` dengan `{ error: 'Akun ini sedang digunakan di perangkat lain. Silakan login ulang.', code: 'SESSION_REPLACED' }`.
- [login.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/auth/login.ts), [logout.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/auth/logout.ts), [me.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/auth/me.ts): Login membuat `crypto.randomUUID()`, menyimpannya ke `users.active_session_id` dan `sid` JWT; logout membersihkan `active_session_id = NULL` secara kondisional (`WHERE id = ? AND active_session_id = ?`); `/api/auth/me` menggunakan `authenticateRequest`.
- [api.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/lib/api.ts), [useOfflineSync.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/hooks/useOfflineSync.ts), [AuthContext.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/contexts/AuthContext.tsx), [App.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/App.tsx), [LoginPage.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/pages/LoginPage.tsx): Menangani HTTP `401 SESSION_REPLACED` secara global dengan menghentikan auto-retry `useOfflineSync` **tanpa menghapus `offlineDb.sync_queue`**, mengarahkan ke `LoginPage`, dan menampilkan banner peringatan beserta jumlah transaksi offline yang aman tersimpan.

### 3. Validasi Anti-Double Exit, Batch Sync Idempoten & Anti-Double Open Shift
- [domain.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/types/domain.ts): Menambahkan `ParkingEntryPayload.device_prefix`, `SyncBatchResponse.skipped_already_completed`, serta `ApiErrorResponse.code` dan `activeShift`.
- [exit.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/parking/exit.ts): Mengunci `UPDATE parking_transactions ... WHERE id = ? AND status = 'PARKED'`, memeriksa `updateResult.meta?.changes`, dan mengembalikan `409 Conflict` (`"Transaksi ini sudah diproses keluar sebelumnya"`) tanpa menimpa data keluar atau memperbarui total shift jika sudah `COMPLETED`.
- [batch.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/sync/batch.ts): Mencatat item `PARKING_EXIT` yang sudah `COMPLETED` (baik saat preload maupun ketika `meta.changes === 0`) ke `skipped_already_completed` dan `syncedKeys` agar batch sukses dan `sync_queue` tidak macet.
- [open.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/shifts/open.ts) & [ShiftsPage.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/pages/ShiftsPage.tsx): Mengembalikan `409 Conflict` beserta data `activeShift` `OPEN` yang sedang aktif, dan memulihkan state shift aktif tersebut di UI saat konflik terdeteksi.

### 4. Device Prefix 2 Angka Murni & Nomor Karcis 6 Digit (`src/`)
- [devicePrefix.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/utils/devicePrefix.ts): Menyediakan `getOrCreateDevicePrefix()`, `setDevicePrefix()`, `isValidDevicePrefix()` (`/^[1-9][1-9]$/`, 81 kombinasi `11`–`99` tanpa `0`), `getNextDailyTicketNumber()` (reset ke `0001` tiap ganti tanggal), dan `syncLocalDailySequence()`.
- [entry.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/functions/api/parking/entry.ts) & [PosWorkspacePage.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/pages/PosWorkspacePage.tsx): Menghasilkan nomor karcis 6 digit angka murni (`110001`–`999999`) baik online maupun offline, tanpa huruf `PK` maupun tanda `-`, serta memperbarui placeholder pencarian `F2`.
- [PrinterConfigTab.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/components/settings/PrinterConfigTab.tsx): Menambahkan kolom **Kode Prefix Perangkat (2 Angka: 11–99)** dengan validasi `/^[1-9][1-9]$/` dan memperbarui preview serta tes cetak struk thermal ke format 6 digit angka murni.
- [devicePrefix.test.ts](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/tests/devicePrefix.test.ts): Unit test otomatis untuk validasi regex, generator 81 kombinasi tanpa `0`, persistensi `localStorage`, dan reset harian `0001`.

## Verification Results
- `npx wrangler d1 migrations apply nomor-parkir-db --local` & `PRAGMA table_info(users)`: **PASS** (`active_session_id` terpasang).
- `npm run typecheck`: **PASS** (`tsc --noEmit`, 0 error).
- `npm run typecheck:functions`: **PASS** (`tsc --noEmit -p tsconfig.functions.json`, 0 error).
- `npm run test:printer`: **PASS** (5/5 tests pass).
- `tests/devicePrefix.test.ts` (via `esbuild` + `node --test`): **PASS** (4/4 tests pass).
- `npm run build`: **PASS** (`vite build` + PWA precache 7 entries, exit code 0).
- Pemeriksaan tipe `any` pada `src/`, `functions/`, dan `tests/`: **0 ditemukan**.
