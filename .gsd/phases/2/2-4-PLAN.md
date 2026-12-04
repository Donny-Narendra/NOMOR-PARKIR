---
phase: 2
plan: 4
wave: 4
depends_on: ["2.3"]
gap_closure: false
---

# Plan 2.4: UI Manajemen Shift & Workspace Pos Parkir (Stitch Fidelity + Keyboard Shortcuts)

## Objective
Mengintegrasikan halaman **Manajemen Shift & Rekonsiliasi** dan halaman utama **Workspace Pos Parkir** sesuai desain Google Stitch ke API Cloudflare D1, lengkap dengan keyboard shortcuts (`1-4`, `Enter`, `F2`) serta integrasi cetak karcis thermal.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/components/layout/AppShell.tsx`
- `src/lib/api.ts`
- `src/lib/printer.ts`
- Stitch HTML Workspace Pos Parkir (`projects/7557117105333144117/files/55829f55f47f4ae68a8bc62916b65395`)
- Stitch HTML Manajemen Shift (`projects/7557117105333144117/files/dbf23df50fb349a4958fdd01b43103a7`)

## Tasks

<task type="auto">
  <name>Halaman Manajemen Shift & Rekonsiliasi Sesuai Desain Stitch</name>
  <files>
    src/pages/ShiftsPage.tsx
  </files>
  <action>
    Implementasikan `ShiftsPage.tsx` mengikuti layar Stitch `648e6597bb3c43c397c5fa7c40efc73c`.

    Steps:
    1. Bagian Atas — Kartu Status Shift Aktif (atau form Buka Shift Baru dengan input `Saldo Kas Awal (Rp)` jika belum ada shift `OPEN`): tampilkan Petugas Aktif, Waktu Buka Shift, Saldo Kas Awal, Total Tunai Berjalan, Total QRIS Statis, Total Karcis VIP (`font-mono-tabular`), dan tombol `Tutup Shift & Setor Kas`.
    2. Bagian Tengah — Panel Form Tutup Shift: tampilkan `Total Tunai Sistem`, input besar `Uang Tunai Fisik di Laci (Rp)`, indikator selisih kas otomatis (`Cocok Rp 0` `#16A34A` / `Kurang -Rp ...` `#DC2626` / `Lebih +Rp ...` `#D97706`), field catatan opsional, dan tombol `Konfirmasi Tutup Shift`.
    3. Bagian Bawah — Tabel Riwayat & Verifikasi Shift: filter tanggal dan tab status (`Semua`, `Menunggu Verifikasi`, `Terverifikasi`), kolom lengkap dengan badge `OPEN`/`CLOSED`/`VERIFIED` serta tombol `Verifikasi` khusus `PENGAWAS`/`ADMIN` pada baris `CLOSED`.

    AVOID: Menggunakan tipe `any` atau membiarkan tombol Verifikasi tampil untuk role `PETUGAS`.
    USE: API `/api/shifts/*` dan styling persis desain Google Stitch.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `ShiftsPage.tsx` terkompilasi tanpa error dan mendukung Buka Shift, Tutup Shift dengan kalkulasi selisih live, serta Verifikasi Shift oleh Pengawas/Admin.
  </done>
</task>

<task type="auto">
  <name>Halaman Workspace Pos Parkir (Split View + Shortcuts 1-4, Enter, F2) & Integrasi AppShell</name>
  <files>
    src/pages/PosWorkspacePage.tsx
    src/components/layout/AppShell.tsx
    src/App.tsx
  </files>
  <action>
    Implementasikan `PosWorkspacePage.tsx` mengikuti layar Stitch `1d11d05565a44523bd3cb40f6c92870b` dan hubungkan ke `AppShell.tsx` & `App.tsx`.

    Steps:
    1. Buat `src/pages/PosWorkspacePage.tsx` dengan Split View 2 kolom (45% Kiri / 55% Kanan):
       - Panel Kiri ("Kendaraan Masuk (Entry)"): Input Plat Nomor besar (`font-mono-tabular`, uppercase, placeholder `B 1234 XYZ`), Grid 2x2 Kartu Pilihan Jenis Kendaraan dari `/api/master/vehicles` lengkap dengan badge shortcut `[1]`–`[4]` dan state terpilih border `#2563EB` tebal, tombol `Cetak Karcis Masuk [Enter]` memanggil `POST /api/parking/entry` lalu `printParkingTicket`.
       - Panel Kanan ("Kendaraan Keluar & Pembayaran (Exit)"): Search bar `Cari Nomor Karcis atau Plat Nomor... [F2]`, tabel `SEDANG PARKIR` (`No. Karcis`, `Plat Nomor`, `Jenis`, `Jam Masuk`, tombol `Proses Keluar`), Card Detail Pembayaran untuk transaksi terpilih dengan 3 tombol metode bayar (`Tunai` `#16A34A`, `QRIS Statis` `#2563EB`, `Gratis / VIP` `#7C3AED` + dropdown alasan wajib `Staf`/`Warga Lokal`/`Tamu Undangan`), dan tombol `Selesaikan Pembayaran`.
       - Keyboard shortcuts global: `1`–`4` (saat fokus tidak di input/select/textarea) memilih jenis kendaraan; `Enter` saat fokus di input plat mengirim entry; `F2` memfokuskan search bar exit.
       - Jika petugas belum membuka shift (`!activeShift`), tampilkan banner/CTA cepat menuju `Manajemen Shift` untuk membuka shift.
    2. Perbarui `src/components/layout/AppShell.tsx` agar menerima prop opsional `activeShiftLabel` dan status koneksi/printer akurat, serta `src/App.tsx` untuk me-render `PosWorkspacePage` (halaman default setelah login) dan `ShiftsPage` dengan sinkronisasi state `activeShift`.

    AVOID: Menambahkan tipe `any` atau merombak layout Split View 45%/55% desain Stitch.
    USE: `NetworkStatusBadge.tsx` tetap di Top Header Bar dan seluruh verifikasi build & typecheck berjalan bersih.
  </action>
  <verify>
    npm run typecheck; npm run typecheck:functions; npm run build; Get-ChildItem -Path src,functions -Recurse -Include *.ts,*.tsx | Select-String -Pattern ":\s*any\b|\bas\s+any\b"
  </verify>
  <done>
    `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus dengan exit code 0, nol tipe `any`, serta seluruh alur Shift, Entry/Exit, dan Printer Thermal terhubung end-to-end.
  </done>
</task>

## Must-Haves
- [ ] `ShiftsPage.tsx` dan `PosWorkspacePage.tsx` mempertahankan layout dan token visual Google Stitch.
- [ ] Keyboard shortcuts (`1-4`, `Enter`, `F2`) serta cetak thermal `58mm`/`80mm` berfungsi terintegrasi.
- [ ] `npm run build` sukses tanpa error TypeScript maupun Vite.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Zero kemunculan tipe `any` di `src/` dan `functions/`
