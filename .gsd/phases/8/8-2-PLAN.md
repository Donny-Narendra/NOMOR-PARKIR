---
phase: 8
plan: 2
wave: 2
depends_on: ["8-1"]
files_modified:
  - src/components/D1StorageCard.tsx
  - src/components/PurgeOldDetailsModal.tsx
  - src/pages/ReportsPage.tsx
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "Kartu 'Penyimpanan Database (Cloudflare D1)' hanya tampil untuk role ADMIN di halaman Dashboard Admin (ReportsPage.tsx) dan responsif di Desktop, Tablet, serta Mobile Android"
    - "Kartu menampilkan ukuran terpakai monospace (misal '12.4 MB / 500 MB (2.5%)'), progress bar dinamis (Hijau < 60%, Amber 60%-85%, Merah > 85%), rincian baris (bulan ini, lama siap hapus, rangkuman bulanan), serta tombol 'Bersihkan Rincian Bulan Lama' dengan badge jumlah baris lama jika > 0"
    - "Modal 'Bersihkan Rincian Bulan Lama (Hard Delete)' menampilkan peringatan permanen Hard Delete sesuai spesifikasi, checkbox pengaman wajib, tombol 'Unduh Backup Excel (.xlsx) & Hapus Permanen', dan alur 2 tahap fail-safe (Tahap 1 gagal -> POST /api/reports/purge tidak dipanggil)"
    - "Setelah Hard Delete berhasil, Dashboard Laporan dan Kartu Pemantau Storage D1 otomatis di-refresh serta menampilkan notifikasi jumlah baris terhapus dan nama file backup .xlsx"
    - "npm run typecheck, npm run typecheck:functions, dan npm run build lulus tanpa error serta uji empiris curl D1 lokal memverifikasi seluruh skenario"
  artifacts:
    - "src/components/D1StorageCard.tsx"
    - "src/components/PurgeOldDetailsModal.tsx"
    - "src/pages/ReportsPage.tsx"
    - "src/utils/exportMonthBackupXlsx.ts"
---

# Plan 8.2: Kartu Pemantau Storage D1, Modal Hard Delete Auto-Backup `.xlsx`, & Verifikasi End-to-End

## Objective
Membangun **Kartu Informasi "Penyimpanan Database (Cloudflare D1)"** khusus `ADMIN` di Dashboard Laporan, menyempurnakan salinan peringatan tegas Hard Delete pada modal `PurgeOldDetailsModal.tsx` (yang sudah terhubung ke generator Excel client-side `src/utils/exportMonthBackupXlsx.ts` secara fail-safe), menghubungkan auto-refresh Dashboard + Kartu Storage D1 pasca penghapusan, dan melaksanakan verifikasi empiris menyeluruh.

Purpose: Memberikan visibilitas langsung atas kapasitas Cloudflare D1 (500 MB) sekaligus pengalaman Hard Delete yang aman dengan backup Excel otomatis.
Output: Komponen `src/components/D1StorageCard.tsx`, pembaruan `src/components/PurgeOldDetailsModal.tsx` & `src/pages/ReportsPage.tsx`, dan verifikasi build + uji empiris D1 lokal.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `src/utils/exportMonthBackupXlsx.ts`
- `src/components/PurgeOldDetailsModal.tsx`
- `src/pages/ReportsPage.tsx`

## Tasks

<task type="auto">
  <name>Create Responsive D1StorageCard Component (ADMIN Only)</name>
  <files>
    src/components/D1StorageCard.tsx
  </files>
  <action>
    Buat komponen baru `src/components/D1StorageCard.tsx` sesuai Design System NOMOR-PARKIR (Slate 50 `#F8FAFC` / Slate 900 `#0F172A`, Border `#E2E8F0`, Primary Blue `#2563EB`, Danger Red `#DC2626`, JetBrains Mono `font-mono-tabular`):
    1. Props TypeScript ketat (tanpa `any`):
       ```ts
       interface D1StorageCardProps {
         status: StorageStatusResponse | null;
         isLoading: boolean;
         errorMessage: string | null;
         onOpenPurgeModal: () => void;
       }
       ```
    2. Tampilkan header kartu dengan ikon `Database` (`lucide-react`) dan judul **"Penyimpanan Database (Cloudflare D1)"**.
    3. Tampilkan **Ukuran Terpakai** dalam `font-mono-tabular`:
       `${status.db_size_mb.toFixed(2)} MB / ${status.max_limit_mb} MB (${status.usage_percent.toFixed(1)}%)` (atau format 1-2 desimal yang bersih).
    4. **Progress Bar Dinamis**:
       - `usage_percent < 60`: Hijau (`bg-[#16A34A]`)
       - `usage_percent >= 60 && usage_percent <= 85`: Amber (`bg-[#D97706]`)
       - `usage_percent > 85`: Merah (`bg-[#DC2626]`)
       - Lebar bar `style={{ width: `${Math.min(100, Math.max(status.usage_percent, status.db_size_bytes > 0 ? 1 : 0))}%` }}` dengan `role="progressbar"` dan atribut `aria-valuenow/min/max`.
    5. **Rincian Ringkas** (grid responsif `grid-cols-1 sm:grid-cols-3 gap-3`):
       - Rincian Bulan Ini: `counts.current_month_transactions.toLocaleString('id-ID')` baris
       - Rincian Lama Siap Hapus: `counts.purgeable_old_transactions.toLocaleString('id-ID')` baris (highlight merah/amber jika `> 0`)
       - Rangkuman Bulanan: `counts.monthly_summaries.toLocaleString('id-ID')` baris (dengan subteks total shifts `counts.shifts`)
    6. **Tombol Aksi Langsung** di dalam kartu:
       - Label **"Bersihkan Rincian Bulan Lama"** (`min-h-[44px]`, outline danger `#DC2626` + ikon `Trash2`).
       - Jika `counts.purgeable_old_transactions > 0`, tampilkan badge bulat angka jumlah baris lama siap hapus di samping label tombol.
    7. Tangani state `isLoading` (skeleton/teks singkat) dan `errorMessage` (alert ringan) secara rapi tanpa merusak layout Mobile Android (`360px`) maupun Desktop (`1440px`).

    AVOID: Menggunakan `overflow-x` atau lebar statis yang menyebabkan horizontal scroll di layar 360px.
  </action>
  <verify>npm run typecheck</verify>
  <done>`src/components/D1StorageCard.tsx` terkompilasi tanpa error, menampilkan ukuran monospace, progress bar 3 warna sesuai ambang `<60%` / `60%-85%` / `>85%`, 3 rincian jumlah baris, dan tombol aksi dengan badge kondisional.</done>
</task>

<task type="auto">
  <name>Integrate D1StorageCard into ReportsPage & Align Hard Delete Warning Copy</name>
  <files>
    src/pages/ReportsPage.tsx
    src/components/PurgeOldDetailsModal.tsx
  </files>
  <action>
    1. Di `src/pages/ReportsPage.tsx`:
       - Tambahkan state `storageStatus: StorageStatusResponse | null`, `isLoadingStorage: boolean`, `storageError: string | null`.
       - Buat callback `loadStorageStatus` yang hanya berjalan saat `isAdmin === true` dan memanggil `api.reports.storageStatus()`. Panggil di `useEffect` saat mount (jika `isAdmin`).
       - Render `<D1StorageCard />` khusus saat `isAdmin` tepat di bawah baris 4 Kartu KPI (dan di atas baris grafik/tabel transaksi).
       - Perbarui `handlePurgeSuccess` dan `handleConfirmRollup` agar memanggil `await Promise.all([loadDashboard(), loadStorageStatus()])` sehingga angka Dashboard dan **Kartu Storage D1** langsung diperbarui secara otomatis.
    2. Di `src/components/PurgeOldDetailsModal.tsx`:
       - Perbarui judul modal menjadi **"Bersihkan Rincian Bulan Lama (Hard Delete)"**.
       - Perbarui kotak peringatan merah dengan teks persis sesuai spesifikasi:
         *"Penghapusan bersifat PERMANEN (Hard Delete). Data rincian yang dihapus tidak dapat dikembalikan dari aplikasi. File backup Excel (.xlsx) akan otomatis diunduh sebelum penghapusan. Angka laporan bulanan & tahunan tetap aman di Rangkuman Bulanan."*
       - Pastikan alur fail-safe 2 tahap (`GET /api/reports/export-month` -> `exportMonthBackupXlsx` -> jeda `500ms` -> `POST /api/reports/purge`) tetap terjaga dan tidak memanggil `purge` jika Tahap 1 gagal.

    AVOID: Memanggil `GET /api/reports/storage-status` saat login sebagai `PENGAWAS` atau `PETUGAS` (cegah request `403` yang tidak perlu dengan guard `if (!isAdmin) return;`).
  </action>
  <verify>npm run typecheck && npm run build</verify>
  <done>`ReportsPage.tsx` menampilkan `D1StorageCard` khusus `ADMIN` dan otomatis me-refresh storage + dashboard setelah purge/rollup; `PurgeOldDetailsModal.tsx` menampilkan peringatan Hard Delete tegas dan lulus build produksi.</done>
</task>

<task type="auto">
  <name>Run Typecheck, Build, and Empirical D1 Local Verification</name>
  <files>
    functions/api/reports/storage-status.ts
    functions/api/reports/purge.ts
    src/utils/exportMonthBackupXlsx.ts
  </files>
  <action>
    Jalankan verifikasi menyeluruh:
    1. Jalankan `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` — pastikan semua exit code 0 dan nol tipe `any`.
    2. Siapkan data uji historis (misal `2026-01` sudah di-rollup + baris `COMPLETED` dan 1 baris `PARKED`, serta `2026-02` belum di-rollup) pada D1 lokal, lalu jalankan `wrangler pages dev dist --local`.
    3. Uji empiris API via `curl`/Node:
       - `GET /api/reports/storage-status` dengan akun `PETUGAS` -> `403`, dengan akun `ADMIN` -> `200` dengan `db_size_bytes > 0` dan `counts` akurat.
       - `POST /api/reports/purge` untuk bulan berjalan -> `400`.
       - `POST /api/reports/purge` untuk bulan belum rollup (`2026-02`) -> `409`.
       - `GET /api/reports/export-month?billing_month=2026-01` -> `200`, verifikasi workbook `.xlsx` memiliki 2 sheet (`Rangkuman Bulanan` & `Rincian Transaksi`) dengan kolom nominal bertipe `number`.
       - `POST /api/reports/purge` untuk `2026-01` -> `200` dengan `deleted_rows` akurat dan `db_size_bytes_after > 0`; cek `SELECT COUNT(*) FROM parking_transactions WHERE billing_month = '2026-01' AND status != 'PARKED'` = `0`, baris `PARKED` tetap utuh, dan total laporan `GET /api/reports/dashboard` identik sebelum vs sesudah purge.
    4. Bersihkan data uji dari D1 lokal setelah verifikasi selesai.

    AVOID: Meninggalkan data dummy pengujian di D1 lokal atau server background `wrangler` tetap berjalan setelah pengujian selesai.
  </action>
  <verify>npm run typecheck && npm run typecheck:functions && npm run build</verify>
  <done>Seluruh build/typecheck lulus, seluruh uji empiris RBAC/Hard Delete/Storage Status/XLSX terverifikasi dengan bukti output nyata, dan D1 lokal kembali bersih.</done>
</task>

## Verification
After all tasks, verify:
- [ ] `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus tanpa error.
- [ ] `GET /api/reports/storage-status` mengembalikan ukuran DB valid dan hitungan 5 tabel akurat khusus `ADMIN`.
- [ ] `POST /api/reports/purge` mengembalikan `400` (bulan berjalan), `409` (belum rollup), dan `200` + `db_size_bytes_after` untuk bulan sudah rollup dengan Hard Delete fisik (`SELECT COUNT(*)` untuk non-`PARKED` = 0, `PARKED` utuh, total Dashboard identik).
- [ ] File `backup-nomor-parkir-YYYY-MM.xlsx` terunduh otomatis dengan 2 sheet lengkap sebelum purge, dan Kartu Storage D1 langsung diperbarui.

## Success Criteria
- [ ] All tasks verified
- [ ] Must-haves confirmed
