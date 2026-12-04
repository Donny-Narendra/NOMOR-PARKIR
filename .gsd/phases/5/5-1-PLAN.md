---
phase: 5
plan: 1
wave: 1
depends_on: []
gap_closure: false
---

# Plan 5.1: Responsive AppShell (Desktop/Tablet/Mobile), Compact NetworkStatusBadge & LoginPage

## Objective
Menjadikan kerangka navigasi utama (`AppShell.tsx`), indikator status jaringan (`NetworkStatusBadge.tsx`), dan halaman `LoginPage.tsx` responsif penuh di Desktop (`lg:`), Tablet (`md:`), dan Mobile Android (`360px–430px`) tanpa horizontal overflow, tanpa mengubah kontrak props `NetworkStatusBadgeProps` atau tema visual NOMOR-PARKIR.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `.gsd/ROADMAP.md`
- `src/components/NetworkStatusBadge.tsx`
- `src/components/layout/AppShell.tsx`
- `src/pages/LoginPage.tsx`

## Tasks

<task type="auto">
  <name>Responsive AppShell & Compact NetworkStatusBadge</name>
  <files>
    src/components/NetworkStatusBadge.tsx
    src/components/layout/AppShell.tsx
  </files>
  <action>
    Refactor `NetworkStatusBadge.tsx` agar tampil kompak pada layar sempit tanpa merusak kontrak TypeScript dan refactor `AppShell.tsx` untuk 3 breakpoint (Desktop, Tablet, Mobile).

    Steps:
    1. Pada `src/components/NetworkStatusBadge.tsx` (pertahankan exact `NetworkStatus` & `NetworkStatusBadgeProps`):
       - Gunakan teks kompak di `< sm` (mis. `Online` / `Offline` / `Sync` + angka `pendingCount` dengan `tabular-nums`, dan label lengkap `Online • Tersinkronisasi` / `Offline • N Antrean` pada `sm:inline`), serta padding lebih ramping di mobile (`px-2.5 sm:px-3.5`) agar Top Header tidak meluap di lebar `360px`.
    2. Pada `src/components/layout/AppShell.tsx`:
       - Desktop (`lg:`): Sidebar penuh `220px` (atau collapsible oleh toggle).
       - Tablet (`md:flex lg:...`): Mini-sidebar `w-16` (`64px`) hanya ikon, disertai tombol toggle untuk membuka drawer overlay menu lengkap.
       - Mobile (`< md`): Sembunyikan sidebar (`hidden md:flex`), tampilkan **Bottom Navigation Bar** fixed (`fixed bottom-0 inset-x-0 h-16 z-30 md:hidden`) untuk 4 menu utama (role-aware), serta tambahkan `pb-20 md:pb-6` pada `<main>` agar konten tidak tertutup bottom bar.
       - Top Header Bar: gunakan `px-3 sm:px-6`, sembunyikan elemen sekunder yang berlebihan di `< sm` (`min-w-0` pada judul agar `truncate` berjalan bersih tanpa horizontal scroll).

    AVOID: Mengubah interface `NetworkStatusBadgeProps`, palet warna high-contrast, atau menyentuh file `/functions/api/`.
    USE: Breakpoint Tailwind standar (`md:`, `lg:`) dan target sentuh/klik minimum `44px`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `AppShell.tsx` dan `NetworkStatusBadge.tsx` terkompilasi tanpa error dan mendukung Desktop `220px`, Tablet `64px` + drawer, serta Mobile Bottom Nav `h-16` tanpa overflow.
  </done>
</task>

<task type="auto">
  <name>Responsive LoginPage</name>
  <files>
    src/pages/LoginPage.tsx
  </files>
  <action>
    Pastikan halaman login tampil proporsional di layar mobile Android (`360px–430px`) maupun desktop.

    Steps:
    1. Ganti `min-h-screen` dengan `min-h-dvh` agar tidak terpotong address bar browser mobile.
    2. Pastikan kartu login memakai `w-full max-w-[420px] mx-4` (dengan padding responsif `p-6 sm:p-8`) dan seluruh input serta tombol `Masuk ke Sistem` tetap `min-h-12` (`48px`).

    AVOID: Menghapus pola geometris halus atau indikator footer `Mode Offline-Ready Aktif` & `v1.0`.
    USE: `min-h-dvh` dan `mx-4` agar aman di layar `360px`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `LoginPage.tsx` lulus `npm run typecheck` dengan layout aman di viewport `360px` hingga `1440px`.
  </done>
</task>

## Must-Haves
- [ ] Desktop sidebar `220px`, Tablet mini-sidebar `64px` + drawer, Mobile fixed Bottom Navigation Bar `h-16` + `pb-20`.
- [ ] `NetworkStatusBadge` tampil kompak di mobile tanpa overflow dan mempertahankan props interface asli.
- [ ] `LoginPage` memakai `min-h-dvh`, `w-full max-w-[420px] mx-4`, `min-h-12`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run typecheck` exit code 0
