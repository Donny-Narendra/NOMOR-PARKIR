---
phase: 7
plan: 2
wave: 2
depends_on: [7.1]
files_modified:
  - src/lib/api.ts
  - src/components/PurgeOldDetailsModal.tsx
  - src/pages/ReportsPage.tsx
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "Tombol 'Bersihkan Rincian Bulan Lama' (outline danger + ikon tempat sampah) tampil di sebelah 'Tutup Buku Bulanan' HANYA untuk role ADMIN dan tidak pernah dirender untuk PENGAWAS/PETUGAS"
    - "Tombol dan modal tetap rapi tanpa horizontal overflow pada Desktop (1440px), Tablet (768px), dan Mobile Android (360px-430px)"
    - "Saat modal dibuka, memanggil GET /api/reports/purgeable-months; jika kosong menampilkan pesan ramah optimal; jika ada menampilkan daftar pilihan bulan, jumlah baris rincian, badge hijau 'Sudah Di-rollup', kotak peringatan merah, dan checkbox pengaman yang men-disable tombol 'Hapus Rincian Permanen' sebelum dicentang"
    - "Setelah purge berhasil, menampilkan notifikasi jumlah baris yang dibersihkan, menutup modal, dan memuat ulang data Dashboard"
    - "Uji empiris curl ke D1 lokal memverifikasi 403 non-ADMIN, 400 bulan berjalan, 409 bulan lalu belum di-rollup, dan 200 bulan lalu sudah di-rollup (menghapus COMPLETED/CANCELLED, mempertahankan PARKED, dan GET /api/reports/dashboard sebelum vs sesudah 100% identik)"
  artifacts:
    - "src/lib/api.ts"
    - "src/components/PurgeOldDetailsModal.tsx"
    - "src/pages/ReportsPage.tsx"
---

# Plan 7.2: Admin Dashboard UI, Responsive Safe Purge Modal & Empirical D1 Verification

## Objective
Menghubungkan endpoint Safe D1 Purge ke API client (`src/lib/api.ts`), membangun komponen modal konfirmasi responsif (`src/components/PurgeOldDetailsModal.tsx`) dan tombol aksi khusus `ADMIN` di header `src/pages/ReportsPage.tsx` sesuai Design System NOMOR-PARKIR (Slate 50/900, Danger Red `#DC2626`), lalu memverifikasi build serta seluruh skenario pengaman secara empiris ke D1 lokal via `curl`.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `src/pages/ReportsPage.tsx`

## Tasks

<task type="auto">
  <name>Add Purge API Client Methods & Build Responsive PurgeOldDetailsModal</name>
  <files>
    src/lib/api.ts
    src/components/PurgeOldDetailsModal.tsx
  </files>
  <action>
    Tambahkan method client API untuk purge di `src/lib/api.ts` dan buat komponen modal konfirmasi khusus `src/components/PurgeOldDetailsModal.tsx` yang responsif di Desktop, Tablet, dan Mobile Android.

    Steps:
    1. Pada `src/lib/api.ts`:
       - Import `PurgeableMonthItem`, `PurgePayload`, `PurgeResponse` dari `../types/domain`.
       - Tambahkan pada `api.reports`:
         * `purgeableMonths: (): Promise<PurgeableMonthItem[]> => requestJson<PurgeableMonthItem[]>('/api/reports/purgeable-months', { method: 'GET' }),`
         * `purge: (payload: PurgePayload): Promise<PurgeResponse> => requestJson<PurgeResponse>('/api/reports/purge', { method: 'POST', body: JSON.stringify(payload) }),`
    2. Buat `src/components/PurgeOldDetailsModal.tsx` (TypeScript strict, tanpa `any`, mengikuti Design System NOMOR-PARKIR: Slate 50/900 `#F8FAFC`/`#0F172A`, Danger Red `#DC2626`, `min-h-[44px]` touch target):
       - Props: `{ isOpen: boolean; onClose: () => void; onPurgeSuccess: (result: PurgeResponse) => Promise<void> | void; }`.
       - Saat `isOpen` menjadi `true`:
         * Reset state lokal (`selectedMonth`, `isConfirmed = false`, `error = null`, `isSubmitting = false`).
         * Panggil `api.reports.purgeableMonths()` dengan status loading.
         * Jika hasil memiliki item, pilih otomatis item pertama (`items[0]?.billing_month ?? ''`).
       - Tampilan isi modal (gunakan `max-h-[90dvh] flex flex-col` pada container dialog agar nyaman di layar mobile kecil tanpa overflow):
         * **Header:** Judul **"Bersihkan Rincian Bulan Lama"** dengan ikon `Trash2` warna `#DC2626` + tombol tutup `X` (`aria-label="Tutup modal"`).
         * **State Loading:** Pesan pemuatan rapi.
         * **State Error:** Kotak alert merah (`bg-[#FEF2F2] border-[#DC2626]/40 text-[#991B1B]`).
         * **State Kosong (`months.length === 0`):** Ikon centang hijau (`CheckCircle2`) + pesan ramah persis sesuai spesifikasi: *"Tidak ada rincian bulan lama yang perlu dibersihkan. Penyimpanan sudah optimal."* + tombol **"Tutup"**.
         * **State Ada Bulan Memenuhi Syarat:**
           - Daftar pilihan bulan (radio card list interaktif, setiap baris responsif `flex flex-wrap items-center justify-between gap-2`) menampilkan:
             * `billing_month` (format `font-mono-tabular font-bold text-[#0F172A]`)
             * Jumlah baris rincian yang akan dihapus (`{item.detail_rows_count.toLocaleString('id-ID')} baris rincian`) + info ringkasan (`{item.summary_total_vehicles.toLocaleString('id-ID')} unit di rangkuman`)
             * Badge hijau **"Sudah Di-rollup"** (`bg-[#DCFCE7] text-[#14532D] border border-[#16A34A]/40`).
           - Kotak peringatan merah (`border-[#DC2626]/40 bg-[#FEF2F2] text-[#991B1B]`):
             *"Tindakan ini menghapus data rincian transaksi bulan terpilih secara permanen untuk menghemat ruang Cloudflare D1. Angka laporan bulanan, tahunan, dan kumulatif TIDAK akan berubah karena sudah tersimpan di Rangkuman Bulanan."*
           - Checkbox pengaman (`min-h-[44px]` clickable label):
             *"Saya mengerti data rincian tidak dapat dikembalikan setelah dihapus."*
           - Footer tombol aksi (`flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5`):
             * **"Batal"** (secondary outline, `disabled={isSubmitting}`)
             * **"Hapus Rincian Permanen"** (`bg-[#DC2626] hover:bg-[#B91C1C] text-white`, **wajib `disabled={!selectedMonth || !isConfirmed || isSubmitting}`**).
       - Saat klik **"Hapus Rincian Permanen"**:
         * Panggil `await api.reports.purge({ billing_month: selectedMonth })`.
         * Jika berhasil, panggil `await onPurgeSuccess(res)` lalu `onClose()`.
         * Jika gagal, tampilkan pesan error dari `ApiClientError` di dalam modal tanpa menutup modal.

    AVOID: Menggunakan tipe `any`, membiarkan tombol eksekusi aktif sebelum checkbox dicentang, atau membuat lebar modal melebihi viewport mobile (`360px`).
    USE: `lucide-react` (`AlertTriangle`, `CheckCircle2`, `Trash2`, `X`) dan token warna konsisten NOMOR-PARKIR (`#0F172A`, `#475569`, `#E2E8F0`, `#F8FAFC`, `#DC2626`, `#FEF2F2`, `#DCFCE7`, `#16A34A`).
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `src/lib/api.ts` menyediakan `api.reports.purgeableMonths` & `api.reports.purge`, dan `src/components/PurgeOldDetailsModal.tsx` terkompilasi bersih dengan seluruh state (loading, empty, selectable list, warning, safety checkbox, submit).
  </done>
</task>

<task type="auto">
  <name>Integrate Admin-Only Purge Button & Modal into ReportsPage</name>
  <files>
    src/pages/ReportsPage.tsx
  </files>
  <action>
    Tambahkan tombol **"Bersihkan Rincian Bulan Lama"** khusus `ADMIN` di sebelah tombol **"Tutup Buku Bulanan"** pada `src/pages/ReportsPage.tsx` dan hubungkan dengan `PurgeOldDetailsModal`.

    Steps:
    1. Import `Trash2` dari `lucide-react`, `PurgeOldDetailsModal` dari `../components/PurgeOldDetailsModal`, dan `PurgeResponse` dari `../types/domain`.
    2. Tambahkan state `const [isPurgeModalOpen, setIsPurgeModalOpen] = useState<boolean>(false);`.
    3. Pada header grup aksi di sebelah tombol **"Tutup Buku Bulanan"** (di dalam blok `{isAdmin && (...)}`):
       - Render tombol **"Bersihkan Rincian Bulan Lama"** dengan gaya *outline danger* (`min-h-[44px] px-3.5 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors`) dan ikon `<Trash2 className="w-4 h-4 shrink-0" />`.
       - Pastikan kedua tombol Admin berada di dalam container `flex flex-wrap items-center gap-2.5` sehingga di layar Mobile Android (`360px–430px`) otomatis membungkus rapi tanpa menyebabkan *horizontal overflow* (`max-w-full`).
       - Jangan pernah merender tombol ini (maupun modalnya) jika `!isAdmin`.
    4. Tambahkan handler `handlePurgeSuccess = async (result: PurgeResponse): Promise<void>`:
       - Set `setErrorMessage(null)`.
       - Set `setSuccessMessage(\`Berhasil membersihkan \${result.deleted_rows.toLocaleString('id-ID')} baris rincian transaksi bulan \${result.billing_month}. Angka laporan di Rangkuman Bulanan tetap terjaga.\`)`.
       - Panggil `await loadDashboard()` untuk memuat ulang data Dashboard.
    5. Render `{isAdmin && <PurgeOldDetailsModal isOpen={isPurgeModalOpen} onClose={() => setIsPurgeModalOpen(false)} onPurgeSuccess={handlePurgeSuccess} />}` di bagian bawah JSX `ReportsPage`.

    AVOID: Merender tombol atau modal untuk role `PENGAWAS` atau `PETUGAS`, mengubah logika tombol "Tutup Buku Bulanan" yang sudah ada, atau menggunakan `whitespace-nowrap` yang memicu overflow di mobile 360px.
    USE: Guard `isAdmin` (`userRole === 'ADMIN'`) yang sudah ada di `ReportsPage.tsx` dan banner `successMessage` yang sudah tersedia.
  </action>
  <verify>
    npm run typecheck; if ($LASTEXITCODE -eq 0) { npm run typecheck:functions }; if ($LASTEXITCODE -eq 0) { npm run build }
  </verify>
  <done>
    `ReportsPage.tsx` menampilkan tombol "Bersihkan Rincian Bulan Lama" hanya untuk `ADMIN`, membuka `PurgeOldDetailsModal`, menampilkan notifikasi sukses + memuat ulang dashboard, dan `npm run typecheck`, `npm run typecheck:functions`, serta `npm run build` semuanya lulus dengan exit code 0.
  </done>
</task>

<task type="auto">
  <name>Empirical Verification Against Local Cloudflare D1 via curl</name>
  <files>
    functions/api/reports/purgeable-months.ts
    functions/api/reports/purge.ts
  </files>
  <action>
    Lakukan verifikasi empiris end-to-end ke instance Cloudflare Pages Functions + D1 lokal (`wrangler pages dev`) menggunakan `curl` (atau `Invoke-RestMethod` / `curl.exe` di Windows PowerShell) untuk membuktikan seluruh aturan ketat dan 4 pengaman server-side bekerja nyata di database D1 lokal.

    Steps:
    1. Pastikan build terbaru sudah tersedia (`npm run build`) dan migrasi D1 lokal (`wrangler d1 migrations apply --local`) sudah terpasang.
    2. Siapkan data uji di D1 lokal (menggunakan `wrangler d1 execute --local`):
       - Bulan lalu A (misal 2 bulan sebelum bulan berjalan): masukkan beberapa baris `parking_transactions` (`COMPLETED`, `CANCELLED`, dan 1 baris `PARKED`) lalu lakukan rollup ke `monthly_summaries` (via `POST /api/reports/rollup`).
       - Bulan lalu B (misal 3 bulan sebelum bulan berjalan): masukkan baris `COMPLETED` di `parking_transactions` **TANPA** baris di `monthly_summaries`.
       - Bulan berjalan: pastikan ada baris `COMPLETED` di `parking_transactions`.
    3. Jalankan `wrangler pages dev dist` di background dan login sebagai `ADMIN` (serta `PENGAWAS` / `PETUGAS` untuk cek RBAC) untuk mendapatkan cookie sesi JWT.
    4. Uji seluruh skenario wajib via `curl.exe`:
       - **RBAC Non-ADMIN:** `GET /api/reports/purgeable-months` dan `POST /api/reports/purge` dengan cookie `PENGAWAS`/`PETUGAS` -> harus mengembalikan HTTP `403`.
       - **Daftar Purgeable:** `GET /api/reports/purgeable-months` sebagai `ADMIN` -> hanya memuat Bulan lalu A (dengan `detail_rows_count` menghitung `COMPLETED` + `CANCELLED`, tidak memasukkan `PARKED`, dan tidak memuat Bulan lalu B maupun bulan berjalan).
       - **Pengaman 1 (Bulan Berjalan):** `POST /api/reports/purge` dengan `billing_month` = bulan berjalan -> harus mengembalikan HTTP `400`.
       - **Pengaman 2 (Belum Tutup Buku):** `POST /api/reports/purge` dengan `billing_month` = Bulan lalu B -> harus mengembalikan HTTP `409` dengan pesan `"Bulan ini belum dilakukan Tutup Buku Bulanan"`.
       - **Snapshot Dashboard Sebelum Purge:** Simpan output JSON `GET /api/reports/dashboard` (bulan berjalan) dan `kpis`/`monthlyTrend`/`vehicleBreakdown` untuk Bulan lalu A.
       - **Eksekusi Purge Aman:** `POST /api/reports/purge` dengan `billing_month` = Bulan lalu A -> harus mengembalikan HTTP `200` dengan `{ success: true, billing_month, deleted_rows }` sesuai jumlah baris `COMPLETED` + `CANCELLED`.
       - **Verifikasi Pasca-Purge:**
         * Cek D1 lokal: baris `COMPLETED` & `CANCELLED` Bulan lalu A = `0`, baris `PARKED` Bulan lalu A masih tetap utuh (`1`), baris `monthly_summaries` Bulan lalu A tetap utuh.
         * Bandingkan output `GET /api/reports/dashboard` sebelum vs sesudah purge -> **100% identik**.
    5. Bersihkan data uji sintetis di D1 lokal dan hentikan server `wrangler pages dev` setelah seluruh bukti tercatat.

    AVOID: Melewatkan salah satu status HTTP (`403`, `400`, `409`, `200`) atau mengklaim lulus tanpa membandingkan respons `GET /api/reports/dashboard` sebelum vs sesudah secara aktual.
    USE: `wrangler pages dev`, `wrangler d1 execute --local`, dan `curl.exe` dengan cookie jar (`-c` / `-b`).
  </action>
  <verify>
    npm run typecheck; if ($LASTEXITCODE -eq 0) { npm run typecheck:functions }; if ($LASTEXITCODE -eq 0) { npm run build }
  </verify>
  <done>
    Seluruh uji empiris `curl` ke D1 lokal lulus (`403` non-ADMIN, `400` bulan berjalan, `409` belum rollup, `200` purge aman mempertahankan `PARKED` dan menghasilkan output `GET /api/reports/dashboard` 100% identik sebelum vs sesudah) serta build dan typecheck lulus tanpa error.
  </done>
</task>

## Must-Haves
- [ ] Tombol **"Bersihkan Rincian Bulan Lama"** hanya muncul untuk `ADMIN` di sebelah **"Tutup Buku Bulanan"** dan responsif tanpa horizontal overflow di Mobile, Tablet, dan Desktop.
- [ ] `PurgeOldDetailsModal.tsx` menampilkan empty state ramah, daftar bulan dengan badge hijau **"Sudah Di-rollup"**, kotak peringatan merah, checkbox pengaman yang men-disable tombol **"Hapus Rincian Permanen"**, serta notifikasi sukses + reload dashboard.
- [ ] `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus tanpa error dan tanpa tipe `any`.
- [ ] Uji empiris `curl` ke D1 lokal memverifikasi `403`, `400`, `409`, dan `200` (mempertahankan `PARKED` & angka `GET /api/reports/dashboard` 100% identik).

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Empirical D1 curl evidence recorded with zero regressions
