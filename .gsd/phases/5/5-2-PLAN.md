---
phase: 5
plan: 2
wave: 2
depends_on: ["5.1"]
gap_closure: false
---

# Plan 5.2: Responsive Workspace Pos Parkir & Manajemen Shift

## Objective
Merefaktor `PosWorkspacePage.tsx` dan `ShiftsPage.tsx` agar nyaman dan bebas horizontal scroll di Mobile Android dan Tablet, sambil mempertahankan 100% Split View 45%/55% serta keyboard shortcuts (`1-4`, `Enter`, `F2`) di layar Desktop (`lg:`).

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `.gsd/ROADMAP.md`
- `src/pages/PosWorkspacePage.tsx`
- `src/pages/ShiftsPage.tsx`

## Tasks

<task type="auto">
  <name>Responsive PosWorkspacePage (Segmented Tab, Card List & Payment Bottom-Sheet)</name>
  <files>
    src/pages/PosWorkspacePage.tsx
  </files>
  <action>
    Implementasikan mode responsif mobile/tablet pada `PosWorkspacePage.tsx` tanpa merusak fungsionalitas desktop maupun logika Dexie.js offline sync.

    Steps:
    1. Pada layar `< lg` (`lg:hidden`), tampilkan **Segmented Tab** dengan 2 tab: `"Kendaraan Masuk"` dan `"Kendaraan Keluar (N)"` (menampilkan jumlah kendaraan `SEDANG PARKIR`). Pada layar `lg:`, tampilkan kedua panel Split View (`lg:grid-cols-12`, 5/7 kolom) sekaligus seperti desain Stitch.
    2. Sembunyikan badge shortcut keyboard (`[1]-[4]` dan `[F2]`) di mobile/tablet dengan `hidden lg:inline-flex` (atau teks petunjuk keyboard `hidden lg:inline`), sambil menjaga listener keyboard desktop tetap aktif 100%.
    3. Pada daftar `"SEDANG PARKIR"`, tampilkan **Card List** (`md:hidden`) untuk layar sempit (plat nomor monospace, nomor karcis, jenis kendaraan, jam masuk, dan tombol `Proses Keluar` `min-h-[44px]`) dan pertahankan tabel bersih pada `hidden md:block`.
    4. Pada layar `< lg`, saat petugas memilih/klik `Proses Keluar`, tampilkan Card Detail Pembayaran sebagai **modal / bottom-sheet** (`fixed inset-0 z-40 ... lg:static`) dengan tombol tutup yang jelas; di `lg:`, tetap tampil inline di bagian bawah panel kanan.

    AVOID: Mengubah endpoint API `/api/parking/*`, antrean Dexie.js `sync_queue`, atau keyboard shortcut desktop (`1-4`, `Enter`, `F2`).
    USE: Utilitas responsif Tailwind (`lg:hidden`, `lg:block`, `md:hidden`, `hidden md:block`) tanpa duplikasi state bisnis.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `PosWorkspacePage.tsx` lulus `npm run typecheck` dan mendukung Segmented Tab + Card List + Payment Bottom-Sheet di `< lg` serta Split View penuh di `lg:`.
  </done>
</task>

<task type="auto">
  <name>Responsive ShiftsPage (Grid Metrik, Stacked Audit Cards & Numeric Keypad)</name>
  <files>
    src/pages/ShiftsPage.tsx
  </files>
  <action>
    Sesuaikan layout `ShiftsPage.tsx` untuk layar mobile dan tablet tanpa mengubah logika API `/api/shifts/*`.

    Steps:
    1. Ubah grid metrik Status Shift Aktif menjadi `grid-cols-2 lg:grid-cols-4` (atau `xl:grid-cols-6` dengan dasar `grid-cols-2 lg:grid-cols-4`) agar terbaca lega di HP maupun tablet.
    2. Tambahkan `inputMode="numeric"` pada input `Saldo Kas Awal (Rp)` dan `Uang Tunai Fisik di Laci (Rp)` agar memunculkan keypad angka di Android.
    3. Pada Riwayat & Verifikasi Shift, tampilkan **Stacked Audit Cards** pada `< md` (`md:hidden`) yang memuat tanggal, nama petugas, status badge, tunai sistem vs fisik, selisih, QRIS, VIP, serta tombol `Verifikasi` (khusus Pengawas/Admin), dan pertahankan tabel penuh pada `hidden md:block`.

    AVOID: Mengubah perhitungan selisih kas atau proteksi role tombol `Verifikasi`.
    USE: `inputMode="numeric"` dan `md:hidden` / `hidden md:block`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `ShiftsPage.tsx` lulus `npm run typecheck` dengan grid metrik responsif, keypad numerik mobile, dan Stacked Audit Cards di `< md`.
  </done>
</task>

## Must-Haves
- [ ] `PosWorkspacePage` mempertahankan Split View + shortcuts di `lg:` dan memakai Segmented Tab + Card List + Payment bottom-sheet di `< lg`.
- [ ] `ShiftsPage` memakai `grid-cols-2 lg:grid-cols-4`, `inputMode="numeric"`, dan Stacked Audit Cards di `< md`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run typecheck` exit code 0
