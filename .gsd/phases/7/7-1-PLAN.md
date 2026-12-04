---
phase: 7
plan: 1
wave: 1
depends_on: []
files_modified:
  - src/types/domain.ts
  - functions/api/reports/purgeable-months.ts
  - functions/api/reports/purge.ts
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "GET /api/reports/purgeable-months hanya mengizinkan role ADMIN (PENGAWAS & PETUGAS ditolak 403 Forbidden)"
    - "GET /api/reports/purgeable-months hanya mengembalikan bulan dengan billing_month < current_month, memiliki minimal 1 baris di monthly_summaries, dan masih memiliki baris di parking_transactions dengan status != 'PARKED', tanpa duplikasi akibat JOIN"
    - "POST /api/reports/purge hanya mengizinkan role ADMIN (PENGAWAS & PETUGAS ditolak 403 Forbidden)"
    - "POST /api/reports/purge menolak format bukan YYYY-MM dan bulan >= current_month dengan 400 Bad Request"
    - "POST /api/reports/purge menolak bulan yang belum ada di monthly_summaries dengan 409 Conflict dan pesan 'Bulan ini belum dilakukan Tutup Buku Bulanan'"
    - "POST /api/reports/purge hanya menjalankan DELETE FROM parking_transactions WHERE billing_month = ? AND status != 'PARKED', mempertahankan kendaraan PARKED dan tidak pernah menyentuh monthly_summaries"
  artifacts:
    - "src/types/domain.ts"
    - "functions/api/reports/purgeable-months.ts"
    - "functions/api/reports/purge.ts"
---

# Plan 7.1: Backend Safe D1 Purge API & Domain Types

## Objective
Membangun kontrak tipe TypeScript ketat (`PurgeableMonthItem`, `PurgePayload`, `PurgeResponse`) dan dua endpoint Cloudflare Pages Functions khusus `ADMIN` di `/functions/api/reports/` (`GET /api/reports/purgeable-months` dan `POST /api/reports/purge`) lengkap dengan 4 pengaman wajib server-side agar rincian transaksi bulan lalu yang sudah di-rollup dapat dibersihkan secara aman tanpa memengaruhi `monthly_summaries` maupun kendaraan berstatus `PARKED`.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `functions/api/reports/rollup.ts`
- `functions/api/reports/dashboard.ts`
- `functions/api/_lib/auth-middleware.ts`
- `functions/api/_lib/types.ts`

## Tasks

<task type="auto">
  <name>Define Strict Domain Types & Implement GET /api/reports/purgeable-months</name>
  <files>
    src/types/domain.ts
    functions/api/reports/purgeable-months.ts
  </files>
  <action>
    Tambahkan kontrak tipe untuk fitur Safe D1 Purge di `src/types/domain.ts` dan buat endpoint `GET /api/reports/purgeable-months` khusus role `ADMIN`.

    Steps:
    1. Pada `src/types/domain.ts`, tambahkan interface TypeScript ketat (tanpa `any`):
       - `export interface PurgeableMonthItem { billing_month: string; detail_rows_count: number; summary_total_vehicles: number; }`
       - `export interface PurgePayload { billing_month: string; }`
       - `export interface PurgeResponse { success: true; billing_month: string; deleted_rows: number; }`
    2. Buat `functions/api/reports/purgeable-months.ts`:
       - Export `onRequestGet = async (context: ApiContext): Promise<Response>`.
       - Panggil `const auth = await requireRoles(context, ['ADMIN']); if (!auth.ok) return auth.response;` agar `PENGAWAS` dan `PETUGAS` otomatis ditolak dengan HTTP `403 Forbidden` (dan unauthenticated `401`).
       - Hitung `const currentMonth = new Date().toISOString().slice(0, 7);`.
       - Eksekusi query SQL berbasis CTE (untuk mencegah perkalian baris akibat JOIN antara banyak `vehicle_type_id` di `monthly_summaries` dan banyak baris di `parking_transactions`):
         ```sql
         WITH summary_months AS (
           SELECT
             billing_month,
             COALESCE(SUM(total_vehicles), 0) AS summary_total_vehicles
           FROM monthly_summaries
           WHERE billing_month < ?
           GROUP BY billing_month
           HAVING COUNT(*) > 0
         ),
         detail_months AS (
           SELECT
             billing_month,
             COUNT(*) AS detail_rows_count
           FROM parking_transactions
           WHERE billing_month < ? AND status != 'PARKED'
           GROUP BY billing_month
           HAVING COUNT(*) > 0
         )
         SELECT
           s.billing_month,
           d.detail_rows_count,
           s.summary_total_vehicles
         FROM summary_months s
         INNER JOIN detail_months d ON d.billing_month = s.billing_month
         ORDER BY s.billing_month DESC
         ```
       - Bind `(currentMonth, currentMonth)` dan petakan hasil ke `PurgeableMonthItem[]` dengan fallback `?? 0` untuk nilai numerik.
       - Kembalikan `jsonResponse(items, 200)` (array langsung `PurgeableMonthItem[]` sesuai spesifikasi).

    AVOID: Melakukan `INNER JOIN` langsung antara `monthly_summaries` dan `parking_transactions` tanpa agregasi CTE terlebih dahulu karena setiap bulan memiliki beberapa baris `vehicle_type_id` di `monthly_summaries` yang akan menggandakan `COUNT(*)` dan `SUM(total_vehicles)`. Hindari juga penggunaan tipe `any` atau mengizinkan role selain `ADMIN`.
    USE: `requireRoles(context, ['ADMIN'])`, CTE `summary_months` + `detail_months`, dan `jsonResponse` dari `../_lib/types`.
  </action>
  <verify>
    npm run typecheck; if ($LASTEXITCODE -eq 0) { npm run typecheck:functions }
  </verify>
  <done>
    `src/types/domain.ts` mengekspor `PurgeableMonthItem`, `PurgePayload`, `PurgeResponse`, dan `functions/api/reports/purgeable-months.ts` terkompilasi tanpa error di TypeScript strict (baik frontend maupun functions).
  </done>
</task>

<task type="auto">
  <name>Implement POST /api/reports/purge with 4 Mandatory Server-Side Safeguards</name>
  <files>
    functions/api/reports/purge.ts
  </files>
  <action>
    Buat endpoint `POST /api/reports/purge` khusus role `ADMIN` yang menegakkan seluruh 4 pengaman wajib di sisi server.

    Steps:
    1. Buat `functions/api/reports/purge.ts`:
       - Export `onRequestPost = async (context: ApiContext): Promise<Response>`.
       - Wajib otorisasi: `const auth = await requireRoles(context, ['ADMIN']); if (!auth.ok) return auth.response;`.
       - Parse body JSON secara aman (`try/catch`, jika gagal kembalikan `errorResponse('Payload JSON tidak valid.', 400)`).
       - Validasi `billing_month`: pastikan string berformat `^\d{4}-\d{2}$` (serta bulan valid `01`–`12`, misal `^\d{4}-(0[1-9]|1[0-2])$`). Jika tidak valid, kembalikan `errorResponse('Format billing_month harus YYYY-MM.', 400)`.
       - **Pengaman 1 (Cegah bulan berjalan / masa depan):** Hitung `const currentMonth = new Date().toISOString().slice(0, 7);`. Jika `billingMonth >= currentMonth`, kembalikan `errorResponse('Dilarang menghapus rincian bulan berjalan atau bulan mendatang.', 400)`.
       - **Pengaman 2 (Cek sudah Tutup Buku Bulanan):** Jalankan `SELECT COUNT(*) AS cnt FROM monthly_summaries WHERE billing_month = ?` dengan `.bind(billingMonth).first<SummaryCountRow>()`. Jika `(summaryCheck?.cnt ?? 0) === 0`, kembalikan `errorResponse('Bulan ini belum dilakukan Tutup Buku Bulanan', 409)`.
       - **Pengaman 3 (Penghapusan aman lintas bulan):** Jalankan tepat query:
         `DELETE FROM parking_transactions WHERE billing_month = ? AND status != 'PARKED'`
         dengan `.bind(billingMonth).run()`. Ambil `const deletedRows = deleteResult.meta.changes ?? 0;`.
       - **Pengaman 4 (Respons terstruktur):** Susun `const responseBody: PurgeResponse = { success: true, billing_month: billingMonth, deleted_rows: deletedRows };` dan kembalikan `jsonResponse(responseBody, 200)`.

    AVOID: Menyentuh, mengubah, atau menghapus baris di tabel `monthly_summaries`; menghapus baris berstatus `'PARKED'`; mempercayai validasi frontend saja; atau menggunakan tipe `any`.
    USE: Prepared statements D1 berparameter (`?`), `requireRoles(context, ['ADMIN'])`, dan tipe `PurgePayload` / `PurgeResponse` dari `../../../src/types/domain`.
  </action>
  <verify>
    npm run typecheck; if ($LASTEXITCODE -eq 0) { npm run typecheck:functions }
  </verify>
  <done>
    `functions/api/reports/purge.ts` terkompilasi tanpa error, menerapkan RBAC `ADMIN`, validasi `YYYY-MM`, pengaman `400` untuk `>= current_month`, pengaman `409` untuk bulan belum di-rollup, dan `DELETE ... WHERE billing_month = ? AND status != 'PARKED'`.
  </done>
</task>

## Must-Haves
- [ ] `GET /api/reports/purgeable-months` dibatasi hanya untuk `ADMIN` (`403` untuk `PENGAWAS`/`PETUGAS`) dan menghitung `detail_rows_count` serta `summary_total_vehicles` secara akurat lewat CTE tanpa duplikasi JOIN.
- [ ] `POST /api/reports/purge` dibatasi hanya untuk `ADMIN` dan menerapkan seluruh 4 pengaman server-side (`400` untuk format salah atau `>= current_month`, `409` jika belum ada di `monthly_summaries`, `DELETE ... AND status != 'PARKED'`, respons `{ success: true, billing_month, deleted_rows }`).
- [ ] `npm run typecheck` dan `npm run typecheck:functions` lulus tanpa error dan tanpa tipe `any`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Zero changes to `monthly_summaries` data or existing `rollup.ts` / `dashboard.ts` logic
