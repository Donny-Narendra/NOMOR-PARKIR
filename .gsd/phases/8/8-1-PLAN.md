---
phase: 8
plan: 1
wave: 1
depends_on: []
files_modified:
  - src/types/domain.ts
  - src/lib/api.ts
  - functions/api/reports/storage-status.ts
  - functions/api/reports/purge.ts
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "GET /api/reports/storage-status hanya mengizinkan role ADMIN (PENGAWAS & PETUGAS ditolak 403 Forbidden, unauthenticated 401)"
    - "GET /api/reports/storage-status mengembalikan { db_size_bytes, db_size_mb, max_limit_mb: 500, usage_percent, counts: { total_transactions, current_month_transactions, purgeable_old_transactions, monthly_summaries, shifts } } menggunakan meta.size_after dengan fallback PRAGMA page_count * PRAGMA page_size"
    - "POST /api/reports/purge hanya mengizinkan role ADMIN, menolak bulan berjalan/mendatang (400), menolak bulan belum rollup (409), menjalankan Hard Delete fisik (DELETE FROM parking_transactions WHERE billing_month = ? AND status != 'PARKED') tanpa VACUUM, dan mengembalikan { success: true, billing_month, deleted_rows, db_size_bytes_after }"
    - "GET /api/reports/purgeable-months dan GET /api/reports/export-month tetap terlindungi RBAC ADMIN (403 untuk role lain) dan bebas tipe any"
  artifacts:
    - "src/types/domain.ts"
    - "src/lib/api.ts"
    - "functions/api/reports/storage-status.ts"
    - "functions/api/reports/purge.ts"
---

# Plan 8.1: Backend Storage Status D1, Hard Delete `db_size_bytes_after`, & Strict Domain Types

## Objective
Menyediakan endpoint pemantau ruang penyimpanan Cloudflare D1 (`GET /api/reports/storage-status`) dan memperbarui respons Hard Delete (`POST /api/reports/purge`) agar menyertakan ukuran database terbaru (`db_size_bytes_after`) dengan kontrak TypeScript ketat tanpa `any` serta RBAC khusus `ADMIN`.

Purpose: Memungkinkan Dashboard Admin memantau pemakaian ruang D1 terhadap batas 500 MB secara akurat dan langsung memperbarui ukuran storage setelah Hard Delete dieksekusi.
Output: Tipe domain baru di `src/types/domain.ts`, client method `api.reports.storageStatus()` di `src/lib/api.ts`, endpoint `functions/api/reports/storage-status.ts`, dan pembaruan `functions/api/reports/purge.ts`.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `functions/api/reports/purge.ts`
- `functions/api/reports/purgeable-months.ts`
- `functions/api/reports/export-month.ts`
- `functions/api/_lib/auth-middleware.ts`
- `functions/api/_lib/types.ts`

## Tasks

<task type="auto">
  <name>Add Strict StorageStatus Types & API Client Method</name>
  <files>
    src/types/domain.ts
    src/lib/api.ts
  </files>
  <action>
    Perbarui kontrak TypeScript ketat (tanpa `any`) untuk status storage D1 dan respons purge:
    1. Di `src/types/domain.ts`:
       - Tambahkan `db_size_bytes_after: number;` pada interface `PurgeResponse`.
       - Tambahkan interface:
         ```ts
         export interface StorageStatusCounts {
           total_transactions: number;
           current_month_transactions: number;
           purgeable_old_transactions: number;
           monthly_summaries: number;
           shifts: number;
         }

         export interface StorageStatusResponse {
           db_size_bytes: number;
           db_size_mb: number;
           max_limit_mb: number;
           usage_percent: number;
           counts: StorageStatusCounts;
         }
         ```
    2. Di `src/lib/api.ts`:
       - Import `StorageStatusResponse` dari `../types/domain`.
       - Tambahkan `storageStatus: (): Promise<StorageStatusResponse> => requestJson<StorageStatusResponse>('/api/reports/storage-status', { method: 'GET' })` pada `api.reports`.

    AVOID: Menggunakan tipe `any` atau membuat `db_size_bytes_after` opsional jika backend selalu mengembalikannya (minimal `0` jika fallback tidak tersedia), agar consumer UI tidak perlu defensive casting yang rapuh.
  </action>
  <verify>npm run typecheck</verify>
  <done>Interface `StorageStatusCounts`, `StorageStatusResponse`, field `PurgeResponse.db_size_bytes_after`, dan `api.reports.storageStatus()` terdefinisi ketat tanpa error TypeScript.</done>
</task>

<task type="auto">
  <name>Implement GET /api/reports/storage-status (ADMIN Only)</name>
  <files>
    functions/api/reports/storage-status.ts
  </files>
  <action>
    Buat Cloudflare Pages Function `functions/api/reports/storage-status.ts`:
    1. Export `onRequestGet = async (context: ApiContext): Promise<Response>`.
    2. Proteksi RBAC wajib: `const auth = await requireRoles(context, ['ADMIN']); if (!auth.ok) return auth.response;` (menolak `PENGAWAS` & `PETUGAS` dengan `403 Forbidden`, unauthenticated `401`).
    3. Hitung `const currentMonth = new Date().toISOString().slice(0, 7);`.
    4. Jalankan query agregasi ringan untuk 5 metrik hitungan baris:
       - `total_transactions`: `SELECT COUNT(*) AS cnt FROM parking_transactions`
       - `current_month_transactions`: `SELECT COUNT(*) AS cnt FROM parking_transactions WHERE billing_month = ?`
       - `purgeable_old_transactions`: `SELECT COUNT(*) AS cnt FROM parking_transactions pt WHERE pt.billing_month < ? AND pt.status != 'PARKED' AND EXISTS (SELECT 1 FROM monthly_summaries ms WHERE ms.billing_month = pt.billing_month)`
       - `monthly_summaries`: `SELECT COUNT(*) AS cnt FROM monthly_summaries`
       - `shifts`: `SELECT COUNT(*) AS cnt FROM shifts`
       Jalankan via `context.env.DB.batch([...])` atau `Promise.all` agar efisien.
    5. Ambil ukuran database dalam byte:
       - Prioritas 1: baca `size_after` dari `result.meta.size_after` (pastikan berupa angka `typeof sizeAfter === 'number' && sizeAfter > 0`).
       - Fallback (untuk Wrangler/Miniflare lokal yang mungkin tidak mengisi `size_after` atau bernilai `0`): jalankan `PRAGMA page_count` dan `PRAGMA page_size`, lalu hitung `pageCount * pageSize`.
    6. Hitung:
       - `maxLimitMb = 500`
       - `dbSizeMb = Number((dbSizeBytes / (1024 * 1024)).toFixed(2))`
       - `usagePercent = Number(Math.min(100, (dbSizeMb / maxLimitMb) * 100).toFixed(2))`
    7. Kembalikan `jsonResponse<StorageStatusResponse>({ db_size_bytes, db_size_mb, max_limit_mb: 500, usage_percent, counts }, 200)`.

    AVOID: Menjalankan `VACUUM` atau `PRAGMA` yang memodifikasi database karena Cloudflare D1 menolak `VACUUM` via Workers API. Jangan melakukan JOIN langsung antara `parking_transactions` dan `monthly_summaries` tanpa `EXISTS` karena menyebabkan perkalian baris (*row multiplication*).
  </action>
  <verify>npm run typecheck:functions</verify>
  <done>`functions/api/reports/storage-status.ts` terkompilasi tanpa error, dilindungi RBAC `ADMIN`, menggunakan `EXISTS` anti-duplikasi untuk `purgeable_old_transactions`, dan mendukung `meta.size_after` dengan fallback `PRAGMA page_count * PRAGMA page_size`.</done>
</task>

<task type="auto">
  <name>Update POST /api/reports/purge to Return db_size_bytes_after</name>
  <files>
    functions/api/reports/purge.ts
  </files>
  <action>
    Perbarui `functions/api/reports/purge.ts` untuk melengkapi respons Hard Delete dengan ukuran database terbaru:
    1. Pertahankan seluruh pengaman wajib yang sudah ada:
       - RBAC `requireRoles(context, ['ADMIN'])` (`403` untuk non-ADMIN).
       - Validasi format `YYYY-MM` (`400`) dan tolak `billingMonth >= currentMonth` (`400`).
       - Verifikasi `monthly_summaries` untuk bulan tersebut tidak kosong (`409` dengan pesan `'Bulan ini belum Tutup Buku Bulanan'`).
       - Eksekusi **Hard Delete** fisik: `DELETE FROM parking_transactions WHERE billing_month = ? AND status != 'PARKED'`.
    2. Baca ukuran database setelah penghapusan dari `deleteResult.meta.size_after`; jika tidak tersedia atau `<= 0` di lingkungan lokal, fallback ke `PRAGMA page_count` * `PRAGMA page_size` (sama seperti di `storage-status.ts`).
    3. Kembalikan `PurgeResponse`:
       ```ts
       const responseBody: PurgeResponse = {
         success: true,
         billing_month: billingMonth,
         deleted_rows: deletedRows,
         db_size_bytes_after: dbSizeBytesAfter,
       };
       ```

    AVOID: Menambahkan kolom soft delete (`deleted_at`/`is_deleted`) atau memanggil `VACUUM` setelah `DELETE` karena melanggar batasan Cloudflare D1 Workers API.
  </action>
  <verify>npm run typecheck && npm run typecheck:functions</verify>
  <done>`POST /api/reports/purge` mengembalikan `{ success: true, billing_month, deleted_rows, db_size_bytes_after }` tanpa `VACUUM`, seluruh 4 endpoint (`/storage-status`, `/purgeable-months`, `/export-month`, `/purge`) lulus `typecheck:functions`.</done>
</task>

## Verification
After all tasks, verify:
- [ ] `npm run typecheck` dan `npm run typecheck:functions` lulus tanpa error dan tanpa tipe `any`.
- [ ] `GET /api/reports/storage-status` mengembalikan HTTP `403` untuk `PETUGAS`/`PENGAWAS` dan HTTP `200` dengan 5 metrik count + `db_size_bytes` valid untuk `ADMIN`.
- [ ] `POST /api/reports/purge` mengembalikan `db_size_bytes_after` tanpa menjalankan `VACUUM`, serta mempertahankan pengaman `400` (bulan berjalan) dan `409` (belum rollup).

## Success Criteria
- [ ] All tasks verified
- [ ] Must-haves confirmed
