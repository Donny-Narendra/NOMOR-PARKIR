---
phase: 12
plan: 2
wave: 2
depends_on:
  - "12-1"
files_modified:
  - src/pages/PosWorkspacePage.tsx
  - src/pages/ShiftsPage.tsx
  - src/App.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Daftar SEDANG PARKIR menghitung durasi menginap sepenuhnya di sisi browser dari `entry_time` yang sudah ada (zero extra D1 queries, tanpa migrasi SQL) dan memperbarui UI lokal setiap 60 detik via `setInterval` dengan cleanup `clearInterval` (0 request ke `/api/...`)."
    - "Filter pill `Semua ({totalParked})` dan `Menginap >24 Jam ({overnightCount})` berfungsi akurat bersama pencarian plat/nomor karcis; saat `Menginap >24 Jam` aktif, daftar diurutkan dari `entry_time` terlama di paling atas."
    - "Kendaraan menginap (`> 24 jam`) memiliki penanda baris/kartu Amber (`bg-amber-50/60 border-l-4 border-l-amber-500`), badge `Menginap • {durasi}`, waktu masuk lintas hari (`DD/MM HH.mm`), dan banner info Amber di panel pembayaran keluar tanpa horizontal overflow di Desktop (`1440px`) maupun Mobile (`390px`)."
    - "Halaman Manajemen Shift (khusus `PENGAWAS` & `ADMIN`) membaca status `PARKED` 1 kali saat mount (tanpa polling) dan menampilkan banner peringatan Amber dengan tautan cepat menuju Pos Parkir berfilter `?filter=overnight` jika `overnightCount > 0`."
  artifacts:
    - "src/pages/PosWorkspacePage.tsx memiliki filter pill `Semua` / `Menginap >24 Jam`, timer UI lokal 60 detik, badge & highlight Amber pada Desktop & Mobile, serta banner info di card pembayaran keluar"
    - "src/pages/ShiftsPage.tsx memiliki banner peringatan ringkas Amber untuk `PENGAWAS` & `ADMIN` dengan tombol/tautan ke Pos Parkir overnight"
    - "src/App.tsx menyinkronkan query param `?filter=overnight` antara URL, `ShiftsPage`, dan `PosWorkspacePage`"
---

# Plan 12.2: Filter & Badge Menginap (>24 Jam) di Pos Parkir dan Indikator Pengawas di Manajemen Shift

<objective>
Mengintegrasikan deteksi kendaraan menginap (`> 24 jam`) ke UI Workspace Pos Parkir (`src/pages/PosWorkspacePage.tsx`), indikator ringkas Pengawas/Admin di Manajemen Shift (`src/pages/ShiftsPage.tsx`), serta navigasi query param `?filter=overnight` di `src/App.tsx`, seluruhnya secara client-side tanpa menambah biaya query Cloudflare D1 maupun API polling.

Purpose: Memastikan Petugas dan Pengawas dapat langsung melihat, memfilter, dan menindaklanjuti kendaraan menginap atau karcis lupa keluar di Desktop maupun Mobile Android (`390px`).
Output: Pembaruan `src/pages/PosWorkspacePage.tsx`, `src/pages/ShiftsPage.tsx`, dan `src/App.tsx`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `.gsd/phases/12/12-1-PLAN.md`
- `src/utils/parkingDuration.ts`
- `src/pages/PosWorkspacePage.tsx`
- `src/pages/ShiftsPage.tsx`
- `src/App.tsx`
</context>

<tasks>

<task type="auto">
  <name>Tambahkan filter Menginap >24 Jam, timer lokal 60s, badge Amber, dan banner pembayaran di PosWorkspacePage</name>
  <files>
    src/pages/PosWorkspacePage.tsx
  </files>
  <action>
    Perbarui `src/pages/PosWorkspacePage.tsx` (tanpa tipe `any` dan tanpa mengubah shortcut `1-4`, `Enter`, `F2`):
    1. Import dari `../utils/parkingDuration`: `formatEntryDateTimeFull`, `formatEntryDateTimeShort`, `formatParkedDuration`, `isOvernightParked`. Import ikon `Clock` dari `lucide-react`.
    2. Perluas `PosWorkspacePageProps` dengan:
       - `initialParkedFilter?: 'all' | 'overnight';`
       - `onParkedFilterChange?: (filter: 'all' | 'overnight') => void;`
    3. Tambahkan state:
       - `parkedFilter: 'all' | 'overnight'` (inisialisasi dari `initialParkedFilter ?? 'all'`, serta sinkronisasi lewat `useEffect` saat `initialParkedFilter` berubah — jika `'overnight'`, set juga `setMobileTab('exit')`).
       - `nowMs: number` (`useState<number>(() => Date.now())`) + `useEffect` menjalankan `window.setInterval(() => setNowMs(Date.now()), 60_000)` dengan cleanup `window.clearInterval(intervalId)`. JANGAN memanggil API atau `loadInitialData()` di dalam interval ini.
    4. Hitung `overnightCount` dengan `useMemo`: jumlah item di `parkedList` dengan `isOvernightParked(tx.entry_time, nowMs)`.
    5. Perbarui `filteredParkedList` (`useMemo`):
       - Filter berdasarkan `searchQuery` (`ticket_number` atau `plate_number`) DAN jika `parkedFilter === 'overnight'`, saring `isOvernightParked(tx.entry_time, nowMs)`.
       - Jika `parkedFilter === 'overnight'`, urutkan hasil dari `entry_time` terlama di paling atas (`new Date(a.entry_time).getTime() - new Date(b.entry_time).getTime()`).
    6. Tepat di bawah search bar (`F2`), tambahkan bar 2 tombol filter pill responsif (`flex flex-wrap items-center gap-2`):
       - Pill 1: `Semua ({parkedList.length})` (`onClick` -> set `'all'` + `onParkedFilterChange?.('all')`).
       - Pill 2: `Menginap >24 Jam` + badge angka `{overnightCount}` (`onClick` -> set `'overnight'` + `onParkedFilterChange?.('overnight')`). Jika `overnightCount > 0`, gunakan gaya peringatan Amber tegas (`bg-amber-50 border-amber-400 text-amber-900` dengan pill angka `bg-[#D97706] text-white` saat tidak dipilih, dan `bg-[#D97706] text-white border-[#D97706]` saat aktif).
    7. Pada **Desktop Table (`md:`)** dan **Mobile Card List (`< md`)**:
       - Cek `const isOvernight = isOvernightParked(tx.entry_time, nowMs);` dan `const durationLabel = formatParkedDuration(tx.entry_time, nowMs);`.
       - Bila `isOvernight === true`:
         - Terapkan highlight baris/kartu `bg-amber-50/60 border-l-4 border-l-amber-500` (saat `isPicked`, pertahankan penanda border kiri Amber dan highlight biru lembut atau ring biru).
         - Tampilkan badge peringatan Amber: `<span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF3C7] border border-[#D97706]/40 text-[#92400E] font-mono-tabular text-[11px] font-bold"><AlertTriangle className="w-3 h-3 shrink-0 text-[#D97706]" /><span>Menginap • {durationLabel}</span></span>`.
       - Gunakan `formatEntryDateTimeShort(tx.entry_time, nowMs)` untuk menampilkan jam/tanggal masuk sehingga kendaraan lintas hari langsung terlihat (`04/12 08.48`).
    8. Di dalam `renderPaymentCardBody()`:
       - Jika `selectedExitTx` berstatus `isOvernightParked(selectedExitTx.entry_time, nowMs)`:
         tampilkan banner peringatan Amber tepat di bawah header detail pembayaran:
         *"Kendaraan ini tercatat masuk sejak {formatEntryDateTimeFull(selectedExitTx.entry_time)} ({formatParkedDuration(selectedExitTx.entry_time, nowMs)}). Tarif tetap flat sesuai kategori."*

    AVOID: Menambah request API di `setInterval`, membuat horizontal overflow pada lebar `390px`, atau memakai tipe `any`.
  </action>
  <verify>npm run typecheck</verify>
  <done>
    Filter pill, timer lokal 60 detik, badge Amber `Menginap • {durasi}`, format tanggal masuk singkat, serta banner pembayaran keluar bekerja di Desktop dan Mobile tanpa error TypeScript.
  </done>
</task>

<task type="auto">
  <name>Tambahkan banner indikator Pengawas di ShiftsPage dan tautan ?filter=overnight di App.tsx</name>
  <files>
    src/pages/ShiftsPage.tsx
    src/App.tsx
  </files>
  <action>
    1. Perbarui `src/pages/ShiftsPage.tsx`:
       - Import `isOvernightParked` dari `../utils/parkingDuration`.
       - Tambahkan prop opsional `onOpenPosOvernight?: () => void;` di `ShiftsPageProps`.
       - Tambahkan state `overnightCount: number` (default `0`).
       - Khusus ketika `canVerify` (`user.role === 'ADMIN' || user.role === 'PENGAWAS'`), muat status `PARKED` **1 kali saat mount** (via `useEffect` tanpa polling/`setInterval`):
         - Jika `navigator.onLine`, coba `const res = await api.parking.active()`, hitung item `isOvernightParked(tx.entry_time)`. Jika offline atau error jaringan, fallback membaca `await offlineDb.local_parked.toArray()`.
         - Pastikan guarded dengan `let isMounted = true` agar aman saat unmount.
       - Jika `canVerify && overnightCount > 0`, tampilkan banner peringatan ringkas Amber di bagian atas `ShiftsPage`:
         - Ikon `AlertTriangle` / `Clock` `#D97706`, warna `border-[#D97706]/50 bg-[#FEF3C7] text-[#78350F]`.
         - Teks: `Terdapat {overnightCount} kendaraan berstatus PARKED lebih dari 24 jam. Periksa di Pos Parkir untuk memastikan tidak ada karcis yang lupa diproses keluar.`
         - Tombol aksi cepat `Lihat Kendaraan Menginap ->` (href/button yang memanggil `onOpenPosOvernight?.()`).
    2. Perbarui `src/App.tsx`:
       - Baca query param `?filter=overnight` pada `window.location.search` saat inisialisasi state `posParkedFilter: 'all' | 'overnight'`.
       - Tambahkan helper untuk menyinkronkan query param `?filter=overnight` di URL tanpa reload halaman (`window.history.replaceState`) saat `posParkedFilter` berubah.
       - Oper `initialParkedFilter={posParkedFilter}` dan `onParkedFilterChange={handleParkedFilterChange}` ke `<PosWorkspacePage />`.
       - Oper `onOpenPosOvernight` ke `<ShiftsPage />` yang menyetel `posParkedFilter` ke `'overnight'`, memperbarui URL `?filter=overnight`, dan mengarahkan `setActiveNav('pos')`.

    AVOID: Melakukan API polling di `ShiftsPage` atau menambahkan endpoint backend baru.
  </action>
  <verify>npm run typecheck</verify>
  <done>
    Pengawas & Admin melihat banner Amber di `ShiftsPage` saat ada kendaraan menginap (`> 24 jam`), klik tautan cepat langsung membuka `PosWorkspacePage` dengan filter `Menginap >24 Jam` aktif dan URL `?filter=overnight`.
  </done>
</task>

<task type="auto">
  <name>Jalankan verifikasi typecheck, unit test, dan build produksi</name>
  <files>
    src/utils/parkingDuration.ts
    tests/parkingDuration.test.ts
    src/pages/PosWorkspacePage.tsx
    src/pages/ShiftsPage.tsx
    src/App.tsx
  </files>
  <action>
    Jalankan seluruh pemeriksaan statis, unit test, dan build produksi:
    1. `npm run typecheck`
    2. `npm run typecheck:functions`
    3. `npm run test:printer`
    4. Unit test `tests/parkingDuration.test.ts` (via esbuild + node)
    5. `npm run build`
    6. Pastikan 0 tipe `any` pada seluruh file Phase 12.

    AVOID: Mengabaikan warning atau error build/typecheck.
  </action>
  <verify>npm run typecheck; npm run typecheck:functions; npm run test:printer; npm run build</verify>
  <done>
    Seluruh typecheck, unit test, dan Vite production build lulus dengan exit code 0 dan 0 tipe `any`.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run typecheck`, `npm run typecheck:functions`, `npm run test:printer`, `tests/parkingDuration.test.ts`, dan `npm run build` semuanya lulus (exit code 0).
- [ ] Zero extra D1 queries, tanpa migrasi SQL baru, tanpa API polling (`setInterval` 60 detik hanya memperbarui state `nowMs`).
- [ ] Tampilan filter pill, badge Amber, dan banner info responsif di Desktop (`1440px`) dan Mobile (`390px`) tanpa horizontal overflow.
</verification>

<success_criteria>
- All tasks verified
- Must-haves confirmed
</success_criteria>
