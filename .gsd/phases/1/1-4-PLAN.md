---
phase: 1
plan: 4
wave: 4
depends_on: ["1.3"]
gap_closure: false
---

# Plan 1.4: Integrasi UI Google Stitch — App Shell, Halaman Login & Pengaturan (Master Tarif & Pengguna)

## Objective
Mengintegrasikan desain Google Stitch ke dalam aplikasi React + TypeScript + Tailwind untuk App Shell (`Sidebar` & `Top Header Bar` dengan `NetworkStatusBadge.tsx`), Halaman Login, serta Halaman Pengaturan (Tab Master Tarif Kendaraan dan Tab Manajemen Pengguna) yang terhubung ke API D1.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/components/NetworkStatusBadge.tsx`
- `src/types/domain.ts`
- Stitch HTML Login (`projects/7557117105333144117/files/9758d18a31aa4683bd26bc3b7294b3fa`)
- Stitch HTML Pengaturan (`projects/7557117105333144117/files/1e1a01ab2a6c48bca538605c613880b6`)

## Tasks

<task type="auto">
  <name>API Client, AuthContext & App Shell Sidebar/TopHeader dari Stitch</name>
  <files>
    src/lib/api.ts
    src/contexts/AuthContext.tsx
    src/components/layout/AppShell.tsx
    src/App.tsx
  </files>
  <action>
    Bangun infrastruktur frontend terketik ketat dan App Shell yang identik dengan layout Sidebar & Top Header Google Stitch.

    Steps:
    1. Buat `src/lib/api.ts`: helper fetch terketik ketat (`credentials: 'include'`) dengan class `ApiClientError` dan fungsi API untuk `auth`, `vehicles`, dan `users`.
    2. Buat `src/contexts/AuthContext.tsx`: memanggil `GET /api/auth/me` saat inisialisasi, menyediakan `user`, `isLoading`, `login()`, dan `logout()`.
    3. Buat `src/components/layout/AppShell.tsx`: Sidebar Kiri collapsible (`220px`/`72px`, brand `NOMOR-PARKIR`, menu `Pos Parkir`, `Manajemen Shift`, `Dashboard Laporan`, `Pengaturan`, info pos `Gerbang Utama A • ID: POS-01`) dan Top Header Bar (`h-16`, judul halaman, badge shift aktif, `NetworkStatusBadge` dengan status default sementara `'online'`, pil `Printer USB Siap`, serta menu profil + tombol keluar).
    4. Konfigurasi `src/App.tsx` untuk routing state antar halaman (Login saat belum login, Pengaturan aktif beserta placeholder rapi untuk Workspace Pos Parkir, Manajemen Shift, dan Dashboard Laporan yang akan diisi di Phase 2 & 4).

    AVOID: Mengubah palet warna, struktur sidebar/header Stitch, atau memodifikasi kontrak props `NetworkStatusBadge.tsx`.
    USE: `src/components/NetworkStatusBadge.tsx` apa adanya di Top Header Bar dan TypeScript strict tanpa `any`.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `AppShell.tsx`, `AuthContext.tsx`, `api.ts`, dan `App.tsx` terkompilasi bersih dengan `npx tsc --noEmit`.
  </done>
</task>

<task type="auto">
  <name>Halaman Login Sesuai Desain Google Stitch</name>
  <files>
    src/pages/LoginPage.tsx
  </files>
  <action>
    Implementasikan `LoginPage.tsx` mengikuti HTML/design screen `Halaman Login - NOMOR-PARKIR` di Stitch secara presisi.

    Steps:
    1. Layout centered card (`max-w-[420px]`, `#FFFFFF`, border `#E2E8F0`, `rounded-lg`) di atas latar `#F8FAFC` dengan pola geometris sangat halus.
    2. Header kartu: logo ikon parkir minimalis warna `#2563EB`, judul `NOMOR-PARKIR` (`Plus Jakarta Sans`), subjudul `Sistem Manajemen Parkir Wisata` (`#475569`).
    3. Form high-contrast: input `Username` (ikon user, `min-h-[48px]`), input `Password` (ikon gembok + tombol toggle lihat/sembunyikan password, `min-h-[48px]`), pesan error inline jelas saat login gagal, dan tombol full-width `#2563EB` `Masuk ke Sistem` (`min-h-[48px]`) dengan state loading.
    4. Footer kartu: indikator status `Mode Offline-Ready Aktif` dengan titik hijau `#16A34A` dan versi `v1.0` (`font-mono-tabular`).

    AVOID: Menambahkan ilustrasi berat atau mengubah teks label Bahasa Indonesia dari desain Stitch.
    USE: Desain persis Stitch Login screen yang terhubung ke `AuthContext.login()`.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `LoginPage.tsx` terkompilasi tanpa error, menampilkan seluruh elemen desain Stitch Login, dan melakukan autentikasi ke `POST /api/auth/login`.
  </done>
</task>

<task type="auto">
  <name>Halaman Pengaturan — Tab Master Tarif Kendaraan & Tab Manajemen Pengguna</name>
  <files>
    src/pages/SettingsPage.tsx
    src/components/settings/VehicleRatesTab.tsx
    src/components/settings/UsersTab.tsx
  </files>
  <action>
    Implementasikan Halaman Pengaturan Sistem sesuai desain Google Stitch screen `da72282a1a304188926cb840caabab53` dengan tab horizontal dan CRUD langsung ke D1.

    Steps:
    1. Buat `src/pages/SettingsPage.tsx` dengan 3 Tab Horizontal (`Master Tarif Kendaraan`, `Manajemen Pengguna`, `Konfigurasi Printer Thermal` — tab 3 menampilkan preview/catatan siap diaktifkan di Phase 2).
    2. Buat `src/components/settings/VehicleRatesTab.tsx`: tombol `+ Tambah Jenis Kendaraan` (`#2563EB`, `min-h-[44px]`), tabel bersih berisi Shortcut Keyboard (badge `JetBrains Mono`), Nama Jenis Kendaraan, Tarif Flat (`Rp ...` `tabular-nums`), Status (toggle `#16A34A`), dan tombol `Edit`, lengkap dengan modal tambah/edit terhubung ke `GET/POST/PUT /api/master/vehicles`.
    3. Buat `src/components/settings/UsersTab.tsx`: tombol `+ Tambah Pengguna`, tabel pengguna (Username, Nama Lengkap, Role badge `ADMIN`/`PENGAWAS`/`PETUGAS`, Status Aktif, tombol `Edit`), serta modal tambah/edit terhubung ke `GET/POST/PUT /api/users`.

    AVOID: Menggunakan tipe `any` pada handler form/API atau membiarkan error validasi gagal diam-diam.
    USE: Komponen high-contrast (`min-h-[44px]`), format Rupiah `tabular-nums`, dan pembaruan state langsung setelah CRUD berhasil.
  </action>
  <verify>
    npx tsc --noEmit; npm run build; Select-String -Path "src\**\*.ts","src\**\*.tsx","functions\**\*.ts" -Pattern ":\s*any\b|\bas\s+any\b"
  </verify>
  <done>
    `npx tsc --noEmit` dan `npm run build` lulus (exit code 0), tidak ada kemunculan tipe `any`, serta seluruh layar Phase 1 terintegrasi sesuai desain Stitch.
  </done>
</task>

## Must-Haves
- [ ] `AppShell` menampilkan Sidebar + Top Header Bar + `NetworkStatusBadge.tsx` sesuai desain Google Stitch.
- [ ] `LoginPage` berfungsi penuh dengan `POST /api/auth/login` dan error state yang jelas.
- [ ] `SettingsPage` Tab Master Tarif Kendaraan & Manajemen Pengguna melakukan CRUD penuh ke `/api/master/vehicles` dan `/api/users`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run build` sukses menghasilkan bundle produksi di `dist/` dengan zero TypeScript errors
