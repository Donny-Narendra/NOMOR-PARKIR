---
phase: 5
plan: 3
wave: 3
depends_on: ["5.2"]
gap_closure: false
---

# Plan 5.3: Responsive Dashboard Laporan, Pengaturan & Final Build Verification

## Objective
Menjadikan halaman **Dashboard & Laporan Keuangan** (`ReportsPage.tsx`) dan **Pengaturan Sistem** (`SettingsPage.tsx`, `VehicleRatesTab.tsx`, `UsersTab.tsx`, `PrinterConfigTab.tsx`) responsif penuh di Mobile Android dan Tablet tanpa horizontal overflow, lalu memverifikasi typecheck dan production build.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `.gsd/ROADMAP.md`
- `src/pages/ReportsPage.tsx`
- `src/pages/SettingsPage.tsx`
- `src/components/settings/VehicleRatesTab.tsx`
- `src/components/settings/UsersTab.tsx`
- `src/components/settings/PrinterConfigTab.tsx`

## Tasks

<task type="auto">
  <name>Responsive ReportsPage (KPI Grid, Chart min-w-0, Mobile Export Dropdown & Transaction Cards)</name>
  <files>
    src/pages/ReportsPage.tsx
  </files>
  <action>
    Refaktor responsivitas `ReportsPage.tsx` tanpa mengubah endpoint `/api/reports/*` atau utilitas `exportReport.ts`.

    Steps:
    1. Kartu KPI: gunakan `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4`.
    2. Baris Visualisasi Data: gunakan `grid-cols-1 lg:grid-cols-12 gap-6` dan tambahkan `min-w-0` pada wrapper kartu grafik (`lg:col-span-8 min-w-0`) serta wrapper rincian kendaraan (`lg:col-span-4 min-w-0`) agar grafik tidak memicu overflow.
    3. Grup tombol Export CSV/Excel/PDF: pada layar `< md` (`md:hidden`), gabungkan ke dalam tombol dropdown `"Export Laporan"` agar header rapi; pada `hidden md:flex`, tampilkan ketiga tombol berdampingan seperti desain Stitch.
    4. Tabel Rincian Transaksi Bulan Berjalan: tampilkan **Card List** pada `< md` (`md:hidden`) yang menampilkan No. Karcis, Plat Nomor, Jenis, Metode Bayar Badge, Nominal, Waktu, dan Keterangan VIP, serta pertahankan tabel penuh pada `hidden md:block`.

    AVOID: Mengubah payload API `/api/reports/dashboard` atau `/api/reports/rollup`.
    USE: `min-w-0`, dropdown export mobile, dan Card List di `< md`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `ReportsPage.tsx` lulus `npm run typecheck` tanpa horizontal overflow di mobile maupun tablet.
  </done>
</task>

<task type="auto">
  <name>Responsive SettingsPage (Horizontal Tabs, Card Lists & Stacked Thermal Preview)</name>
  <files>
    src/pages/SettingsPage.tsx
    src/components/settings/VehicleRatesTab.tsx
    src/components/settings/UsersTab.tsx
    src/components/settings/PrinterConfigTab.tsx
  </files>
  <action>
    Refaktor responsivitas keempat komponen halaman Pengaturan Sistem tanpa mengubah logika CRUD atau printer WebUSB/Bluetooth.

    Steps:
    1. `SettingsPage.tsx`: pastikan container tab horizontal memakai `overflow-x-auto whitespace-nowrap` dan `min-w-0`.
    2. `VehicleRatesTab.tsx` & `UsersTab.tsx`: tambahkan tampilan **Card List** di mobile (`md:hidden`) untuk setiap baris tarif kendaraan / pengguna (lengkap dengan toggle status & tombol `Edit`) dan pertahankan tabel penuh pada `hidden md:block`.
    3. `PrinterConfigTab.tsx`: gunakan `grid-cols-1 lg:grid-cols-12` sehingga form berada di atas dan preview struk berada di bawah pada layar `< lg`; pastikan lebar struk preview menggunakan `w-full max-w-[260px]` / `max-w-[320px]` agar aman di layar `360px`.

    AVOID: Mengubah logika WebUSB, Web Bluetooth, Browser Print, atau endpoint `/api/master/vehicles` & `/api/users`.
    USE: `md:hidden` Card List dan `max-w-full` pada preview struk.
  </action>
  <verify>
    npm run typecheck; npm run typecheck:functions; npm run build; Get-ChildItem -Path src,functions -Recurse -Include *.ts,*.tsx | Select-String -Pattern ":\s*any\b|\bas\s+any\b"
  </verify>
  <done>
    `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus dengan exit code 0 dan nol kemunculan tipe `any`.
  </done>
</task>

## Must-Haves
- [ ] `ReportsPage` memiliki KPI `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`, chart `min-w-0`, Export dropdown di mobile, dan Card List transaksi.
- [ ] `SettingsPage` memiliki tab `overflow-x-auto whitespace-nowrap`, Card List tarif & pengguna di `< md`, dan preview printer stacked di `< lg`.
- [ ] `npm run build` sukses tanpa error TypeScript maupun Vite.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Zero kemunculan tipe `any` di `src/` dan `functions/`
