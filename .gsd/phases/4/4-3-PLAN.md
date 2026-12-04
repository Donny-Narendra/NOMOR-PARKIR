---
phase: 4
plan: 3
wave: 3
depends_on: ["4.2"]
gap_closure: false
---

# Plan 4.3: UI Dashboard & Laporan Keuangan (Stitch Fidelity) & Verifikasi Build Cloudflare Pages

## Objective
Mengintegrasikan halaman **Dashboard & Laporan Keuangan** sesuai desain Google Stitch (`63b4e6de765548ed8c304e245be3abc4`), menghubungkannya ke `src/App.tsx`, serta menjalankan verifikasi penuh typecheck, zero `any`, PWA service worker, dan build produksi Cloudflare Pages.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/lib/api.ts`
- `src/lib/exportReport.ts`
- `src/App.tsx`
- Stitch HTML Dashboard Laporan (`projects/7557117105333144117/files/25de2deb6c394c929ed7951f508decaf`)

## Tasks

<task type="auto">
  <name>Halaman Dashboard & Laporan Keuangan Sesuai Desain Google Stitch & Integrasi App</name>
  <files>
    src/pages/ReportsPage.tsx
    src/App.tsx
  </files>
  <action>
    Implementasikan `ReportsPage.tsx` mengikuti layar Stitch `63b4e6de765548ed8c304e245be3abc4` dan aktifkan di `src/App.tsx`.

    Steps:
    1. Header Halaman: Judul `Dashboard & Laporan Parkir`, subjudul `Menampilkan rincian bulan berjalan + agregat rangkuman bulan sebelumnya`, selector bulan, grup tombol `Export CSV`, `Export Excel`, `Export PDF`, serta tombol sekunder berikon arsip `Tutup Buku Bulanan` (khusus `ADMIN`) dengan modal konfirmasi yang memanggil `POST /api/reports/rollup`.
    2. Baris 1 — 4 Kartu KPI (`grid-cols-1 md:grid-cols-2 xl:grid-cols-4`): `Total Pendapatan Kumulatif` (`font-mono-tabular`), `Pendapatan Bulan Ini` (rincian Tunai + QRIS), `Total Kendaraan Bulan Ini`, dan `Karcis Gratis / VIP Bulan Ini` (badge ungu `#7C3AED` dengan tombol/link `Lihat Audit` yang otomatis memfilter tabel ke metode `VIP`).
    3. Baris 2 — Visualisasi Data (65% Kiri / 35% Kanan): Kiri grafik batang (`Bar Chart`) `Tren Pendapatan Bulanan` berwarna `#2563EB` dengan label bulan & tooltip nominal; Kanan kartu `Rincian per Jenis Kendaraan Bulan Ini` dengan progress bar `#2563EB`, jumlah unit, dan total Rupiah (`font-mono-tabular`).
    4. Baris 3 — Tabel Rincian Transaksi Bulan Berjalan: filter cepat (pencarian Plat/Karcis, Filter Jenis Kendaraan, Filter Metode Bayar `Tunai`/`QRIS`/`VIP`), kolom `No. Karcis`, `Waktu Masuk/Keluar`, `Plat Nomor`, `Jenis`, `Metode Bayar` (badge hijau/biru/ungu), `Nominal`, `Keterangan VIP`, dan pagination (`Menampilkan X-Y dari Z transaksi bulan ini`).
    5. Hubungkan `ReportsPage` ke `src/App.tsx` menggantikan placeholder `reports`.

    AVOID: Mengubah palet warna, grid, atau bahasa UI dari desain Google Stitch.
    USE: `font-mono-tabular` untuk seluruh angka nominal/statistik dan verifikasi build Cloudflare Pages di akhir.
  </action>
  <verify>
    npm run typecheck; npm run typecheck:functions; npm run build; Test-Path dist\sw.js; Get-ChildItem -Path src,functions -Recurse -Include *.ts,*.tsx | Select-String -Pattern ":\s*any\b|\bas\s+any\b"
  </verify>
  <done>
    `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus (exit code 0), `dist/sw.js` tersedia, 0 tipe `any`, dan seluruh 5 layar Stitch terintegrasi penuh.
  </done>
</task>

## Must-Haves
- [ ] `ReportsPage.tsx` selaras penuh dengan desain Google Stitch (`Dashboard & Laporan Keuangan`).
- [ ] Tutup Buku Bulanan (`POST /api/reports/rollup`) dan Export CSV/Excel/PDF berfungsi.
- [ ] Production build Cloudflare Pages (`dist/`) terverifikasi tanpa error.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Zero `any` across `src/` and `functions/`
