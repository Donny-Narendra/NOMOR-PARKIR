---
phase: 10
plan: 3
wave: 2
gap_closure: false
---

# Plan 10.3: UI Modal Pembatalan Karcis (Pos Parkir) & Integrasi Manajemen Shift

## Objective
Menambahkan tombol aksi sekunder **"Batalkan"** beserta Modal Pembatalan Karcis responsif pada daftar kendaraan `SEDANG PARKIR` di Workspace Pos Parkir (`PosWorkspacePage.tsx`), serta menampilkan indikator jumlah karcis `CANCELLED` dan item audit `PENDING_REVIEW` pada halaman Manajemen Shift (`ShiftsPage.tsx`).

## Context
Load these files for context:
- `src/pages/PosWorkspacePage.tsx`
- `src/pages/ShiftsPage.tsx`
- `src/hooks/useOfflineSync.ts`
- `src/lib/api.ts`
- `src/types/domain.ts`

## Tasks

<task type="auto">
  <name>Buat komponen CancelTicketModal.tsx yang responsif dan mendukung offline</name>
  <files>
    src/components/CancelTicketModal.tsx
  </files>
  <action>
    Buat komponen `src/components/CancelTicketModal.tsx` sesuai Design System NOMOR-PARKIR:
    1. Tampilkan ringkasan karcis yang akan dibatalkan: Nomor Karcis, Plat Nomor, dan Jenis Kendaraan dengan font `font-mono-tabular` (`JetBrains Mono`).
    2. Sediakan pilihan alasan wajib (`CancelReasonCategory`):
       - `Salah Input Plat`
       - `Salah Jenis Kendaraan`
       - `Kendaraan Batal Masuk`
       - `Lainnya`
    3. Sediakan field `Catatan Tambahan` (`textarea`/`input`). Jika `reason_category === 'Lainnya'`, tampilkan validasi wajib minimal 5 karakter dan nonaktifkan tombol submit hingga valid.
    4. Tombol utama **"Konfirmasi Batalkan Karcis"** menggunakan warna Danger Red `#DC2626` (`hover:bg-[#B91C1C]`), tinggi sentuh nyaman di mobile (`min-h-[44px]`), dan state loading saat memproses.
    5. Layout modal responsif untuk Mobile (`390px`), Tablet (`768px`), dan Desktop (`1440px`) tanpa overflow.

    AVOID: Menggunakan tipe `any` atau mengizinkan submit ketika `Lainnya` dipilih dengan catatan < 5 karakter.
    USE: State terketik (`CancelReasonCategory`) dan validasi client-side yang sinkron dengan backend.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    Komponen `CancelTicketModal.tsx` siap digunakan, responsif di seluruh viewport, dan menerapkan aturan validasi alasan wajib.
  </done>
</task>

<task type="auto">
  <name>Integrasikan tombol Batalkan di PosWorkspacePage.tsx (Desktop & Mobile)</name>
  <files>
    src/pages/PosWorkspacePage.tsx
  </files>
  <action>
    Perbarui `src/pages/PosWorkspacePage.tsx`:
    1. Pada daftar kendaraan **SEDANG PARKIR** baik di tabel desktop (`hidden md:block`) maupun card list mobile (`md:hidden`), tambahkan tombol aksi sekunder **"Batalkan"** dengan ikon silang merah (`XCircle` / `X` dari `lucide-react`, warna `#DC2626` / outline merah halus).
    2. Klik tombol **"Batalkan"** membuka `CancelTicketModal` untuk transaksi tersebut.
    3. Saat user mengonfirmasi pembatalan:
       - Jika online: panggil `api.parking.cancel({ transaction_id, reason_category, reason_notes })`. Jika gagal karena offline/jaringan, fallback ke `enqueueOfflineCancel(...)` di `useOfflineSync`.
       - Jika offline: langsung panggil `enqueueOfflineCancel(...)` agar masuk ke `sync_queue` (`Dexie.js`) dan langsung menghapus karcis dari `local_parked`.
       - Refresh daftar kendaraan sedang parkir dan tampilkan toast/feedback sukses yang jelas (menyebutkan status `PENDING_REVIEW` untuk `PETUGAS` atau `APPROVED` untuk `PENGAWAS`/`ADMIN`).

    AVOID: Memicu shortcut keyboard `1-4` atau `Enter` milik form Entry saat modal pembatalan sedang terbuka.
    USE: Guard `if (cancellingTx !== null) return;` pada listener keyboard global di `PosWorkspacePage.tsx`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    Tombol "Batalkan" muncul rapi pada tabel desktop dan card mobile `SEDANG PARKIR`, membuka `CancelTicketModal`, dan bekerja baik saat online maupun offline via `sync_queue`.
  </done>
</task>

<task type="auto">
  <name>Tampilkan hitungan CANCELLED & PENDING_REVIEW di ShiftsPage.tsx</name>
  <files>
    src/pages/ShiftsPage.tsx
  </files>
  <action>
    Perbarui `src/pages/ShiftsPage.tsx` agar Pengawas/Admin langsung melihat anomali sebelum memverifikasi shift:
    1. Pada tabel Riwayat Shift (desktop) dan Stacked Audit Cards (mobile):
       - Tampilkan badge hitungan **Batal (`CANCELLED`)** dalam warna Danger Red `#DC2626` jika `cancelled_count > 0` (atau netral `0 Batal`).
       - Tampilkan badge peringatan **Perlu Review (`PENDING_REVIEW`)** dalam warna Amber (`#D97706`) jika `pending_review_count > 0` agar Pengawas tahu ada pengecualian yang belum disetujui sebelum menekan tombol Verifikasi Shift.
    2. Jika user adalah `PENGAWAS` atau `ADMIN` dan terdapat tombol/link cepat "Buka Log Audit", arahkan ke halaman/tab Log Audit Pembatalan & VIP (menerima callback navigasi opsional `onOpenAuditLog?: (shiftId?: number) => void`).

    AVOID: Memecah layout kartu shift di mobile (`390px`) dengan badge yang terlalu lebar.
    USE: `flex-wrap gap-1.5` dengan badge kompak dan `font-mono-tabular`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `ShiftsPage.tsx` menampilkan `cancelled_count` dan `pending_review_count` pada baris tabel desktop dan kartu mobile, serta menyediakan akses cepat ke Log Audit untuk `PENGAWAS` & `ADMIN`.
  </done>
</task>

## Must-Haves
- [ ] Tombol "Batalkan" tersedia pada daftar `SEDANG PARKIR` di desktop & mobile `PosWorkspacePage.tsx`.
- [ ] `CancelTicketModal.tsx` mewajibkan pilihan alasan dan catatan >= 5 karakter untuk `Lainnya`, serta aman terhadap shortcut keyboard saat modal terbuka.
- [ ] Pembatalan saat offline tercatat ke `sync_queue` (`Dexie.js`) dan karcis langsung hilang dari daftar parkir aktif.
- [ ] `ShiftsPage.tsx` menampilkan hitungan `CANCELLED` dan `PENDING_REVIEW` pada setiap baris/kartu shift.

## Success Criteria
- [ ] `npm run typecheck` exit code 0 tanpa error
