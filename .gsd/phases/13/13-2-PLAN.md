---
phase: 13
plan: 2
wave: 2
depends_on:
  - "13-1"
files_modified:
  - src/pages/ShiftsPage.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Zero extra D1 cost & tanpa migrasi SQL atau endpoint baru: seluruh teks rekap dirangkai di browser dari data `ShiftRecord` (termasuk `vip_count` dan `cancelled_count`) dan `loadPrinterConfig().venueName`."
    - "RBAC ditegakkan: tombol **Rekap WA** dan **Salin Teks** hanya muncul untuk role `PENGAWAS` dan `ADMIN` (`canVerify === true`) pada shift berstatus `VERIFIED`."
    - "Pada Tabel Riwayat Shift (Desktop) dan Card List (Mobile `390px`), tombol hijau **Rekap WA** dan tombol **Salin Teks** tampil rapi tanpa horizontal overflow, dan klik **Salin Teks** menampilkan toast *\"Rekap shift berhasil disalin ke clipboard\"* tanpa menghilangkan banner sukses verifikasi."
    - "Tepat setelah Pengawas/Admin klik **Verifikasi Shift** (`POST /api/shifts/:id/verify` sukses), banner sukses menampilkan tombol cepat **Bagikan Rekap ke WhatsApp** dan **Salin Teks** (dengan `cancelled_count` tetap terjaga dari data shift sebelum verifikasi)."
  artifacts:
    - "src/pages/ShiftsPage.tsx mengintegrasikan tombol **Rekap WA** & **Salin Teks** di Desktop Table, Mobile Card List, serta aksi cepat pasca-verifikasi"
---

# Plan 13.2: Integrasi UI Manajemen Shift & Aksi Cepat Pasca-Verifikasi

<objective>
Mengintegrasikan tombol **Rekap WA** (`https://wa.me/?text=...`) dan **Salin Teks** ke halaman Manajemen Shift (`src/pages/ShiftsPage.tsx`) untuk `PENGAWAS` dan `ADMIN` pada shift berstatus `VERIFIED` di Desktop maupun Mobile Android (`390px`), termasuk tombol cepat **"Bagikan Rekap ke WhatsApp"** tepat setelah klik **Verifikasi Shift**.

Purpose: Memungkinkan Pengawas/Admin membagikan laporan tutup shift yang sudah terverifikasi ke grup WhatsApp pengelola dalam 1 klik langsung dari daftar riwayat maupun sesaat setelah verifikasi selesai.
Output: Pembaruan `src/pages/ShiftsPage.tsx`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `.gsd/phases/13/13-1-PLAN.md`
- `src/utils/whatsappShiftRecap.ts`
- `src/pages/ShiftsPage.tsx`
- `src/lib/printer.ts`
- `functions/api/shifts/[id]/verify.ts`
</context>

<tasks>

<task type="auto">
  <name>Tambahkan tombol Rekap WA dan Salin Teks pada Tabel Desktop dan Card List Mobile di ShiftsPage</name>
  <files>
    src/pages/ShiftsPage.tsx
  </files>
  <action>
    Perbarui `src/pages/ShiftsPage.tsx` (tanpa tipe `any` dan tanpa menambah query D1/endpoint API):
    1. Import `buildShiftRecapText`, `copyRecapToClipboard`, `openWhatsAppRecap` dari `../utils/whatsappShiftRecap`, dan `loadPrinterConfig` dari `../lib/printer`.
    2. Import ikon `Check`, `Copy`, `MessageCircle`, `X` dari `lucide-react` (atau gunakan komponen SVG ikon WhatsApp kecil yang bersih jika lebih jelas, bersama `Copy`, `Check`, `X`).
    3. Buat helper lokal `resolvePlaceName(): string` yang membaca `loadPrinterConfig().venueName.trim() || 'NOMOR-PARKIR'`.
    4. Tambahkan state terpisah:
       - `copyToastMessage: string | null` (untuk notifikasi *"Rekap shift berhasil disalin ke clipboard"* agar tidak menimpa `successMessage` / `lastVerifiedShift`).
       - `copiedShiftId: ShiftId | null` (untuk menampilkan ikon `Check` sementara pada baris yang baru disalin).
       - Gunakan `useEffect` untuk membersihkan timer `setTimeout` saat unmount atau state berubah.
    5. Tambahkan handler `handleShareWhatsApp(shift: ShiftRecord): void` dan `handleCopyShiftRecap(shift: ShiftRecord): Promise<void>`:
       - Susun pesan via `buildShiftRecapText(shift, resolvePlaceName())`.
       - `handleShareWhatsApp`: panggil `openWhatsAppRecap(text)`.
       - `handleCopyShiftRecap`: panggil `const ok = await copyRecapToClipboard(text);`. Jika `ok`, set `copiedShiftId(shift.id)` dan `copyToastMessage('Rekap shift berhasil disalin ke clipboard')`; jika gagal, set `errorMessage('Gagal menyalin rekap shift ke clipboard.')`.
    6. Pada **Tabel Riwayat Shift (Desktop, `hidden md:block`)** di kolom `Aksi` (`canVerify`):
       - Jika `shift.status === 'VERIFIED'`: tampilkan grup tombol sejajar kanan (`flex flex-col items-end gap-1`):
         * Baris tombol (`inline-flex items-center gap-1.5`):
           - Tombol hijau **Rekap WA** (`bg-[#16A34A] hover:bg-[#15803D] text-white min-h-[36px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap`).
           - Tombol ikon **Salin Teks** (`min-h-[36px] px-2.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#334155] text-xs font-semibold inline-flex items-center gap-1`, `aria-label="Salin Teks"`, `title="Salin Teks"`).
         * Tampilkan keterangan kecil `Oleh {shift.verified_by_name}` di bawah grup tombol bila tersedia.
    7. Pada **Mobile Stacked Audit Cards (`md:hidden`)**:
       - Jika `canVerify && shift.status === 'VERIFIED'`:
         * Tampilkan `Terverifikasi oleh {shift.verified_by_name}` (jika ada) dan grup tombol `flex items-center gap-2` (aman pada lebar `390px` tanpa horizontal overflow):
           - Tombol utama `flex-1 min-h-[44px] px-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5`: **Rekap WA**.
           - Tombol sekunder `shrink-0 min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#0F172A] text-xs font-semibold inline-flex items-center justify-center gap-1.5`: **Salin Teks**.

    AVOID: Menampilkan tombol Rekap WA/Salin Teks kepada role `PETUGAS`, memicu API request saat klik tombol, menyebabkan horizontal overflow pada viewport `390px`, atau memakai tipe `any`.
  </action>
  <verify>npm run typecheck</verify>
  <done>
    Tombol **Rekap WA** dan **Salin Teks** tampil rapi untuk `PENGAWAS` & `ADMIN` pada shift `VERIFIED` di Desktop Table dan Mobile Card List (`390px`) tanpa error TypeScript.
  </done>
</task>

<task type="auto">
  <name>Tambahkan tombol cepat Bagikan Rekap ke WhatsApp tepat setelah Verifikasi Shift sukses</name>
  <files>
    src/pages/ShiftsPage.tsx
  </files>
  <action>
    Perbarui alur verifikasi dan area notifikasi sukses di `src/pages/ShiftsPage.tsx`:
    1. Tambahkan state `lastVerifiedShift: ShiftRecord | null` (default `null`).
    2. Perbarui `handleVerifyShift(shiftId: ShiftId)`:
       - Sebelum memanggil API, cari `const prevShift = shifts.find((item) => item.id === shiftId);`.
       - Reset `setLastVerifiedShift(null)` di awal submit.
       - Tangkap `const { shift: verifiedShift } = await api.shifts.verify(shiftId);`.
       - Karena `functions/api/shifts/[id]/verify.ts` tidak menyertakan `cancelled_count` / `pending_review_count`, gabungkan dari memori state sebelumnya tanpa query D1 baru:
         ```ts
         const mergedVerifiedShift: ShiftRecord = {
           ...verifiedShift,
           cancelled_count: verifiedShift.cancelled_count ?? prevShift?.cancelled_count ?? 0,
           pending_review_count:
             verifiedShift.pending_review_count ?? prevShift?.pending_review_count ?? 0,
         };
         ```
       - Set `setLastVerifiedShift(mergedVerifiedShift);` dan `setSuccessMessage(\`Shift #\${shiftId} berhasil diverifikasi.\`);`.
       - Panggil `await loadShifts();`.
    3. Perbarui render banner `successMessage` di bagian atas `ShiftsPage`:
       - Gunakan layout responsif (`flex flex-wrap items-center justify-between gap-3`) agar rapi di Desktop dan Mobile `390px`.
       - Bila `canVerify && lastVerifiedShift !== null`, tampilkan aksi cepat di dalam banner sukses:
         * Tombol hijau **"Bagikan Rekap ke WhatsApp"** (`min-h-[40px] px-3.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold inline-flex items-center gap-1.5`) memanggil `handleShareWhatsApp(lastVerifiedShift)`.
         * Tombol **"Salin Teks"** (`min-h-[40px] px-3 rounded-lg border border-[#16A34A]/40 bg-white hover:bg-[#F0FDF4] text-[#14532D] text-xs font-semibold inline-flex items-center gap-1.5`) memanggil `void handleCopyShiftRecap(lastVerifiedShift)`.
         * Tombol tutup (`X`) untuk menyembunyikan banner (`setSuccessMessage(null); setLastVerifiedShift(null);`).
    4. Render toast notifikasi `copyToastMessage` (*"Rekap shift berhasil disalin ke clipboard"*) di blok terpisah (mis. floating bottom toast / banner status ringan) agar klik **Salin Teks** tidak menghilangkan tombol **"Bagikan Rekap ke WhatsApp"** di banner verifikasi.

    AVOID: Mengubah `functions/api/shifts/[id]/verify.ts` atau menambah query D1, menimpa `lastVerifiedShift` saat menyalin teks, atau memakai tipe `any`.
  </action>
  <verify>npm run typecheck</verify>
  <done>
    Sesaat setelah Pengawas/Admin memverifikasi shift, banner sukses langsung menyediakan tombol **Bagikan Rekap ke WhatsApp** dan **Salin Teks** dengan data shift lengkap termasuk `cancelled_count` dan `vip_count`.
  </done>
</task>

<task type="auto">
  <name>Jalankan verifikasi statis, unit test, dan build produksi</name>
  <files>
    src/utils/whatsappShiftRecap.ts
    tests/whatsappShiftRecap.test.ts
    src/pages/ShiftsPage.tsx
  </files>
  <action>
    Jalankan pemeriksaan menyeluruh setelah implementasi selesai:
    1. `npm run typecheck`
    2. `npm run typecheck:functions`
    3. `npm run test:printer`
    4. Unit test `tests/whatsappShiftRecap.test.ts` (via esbuild + node)
    5. `npm run build`
    6. Pastikan 0 tipe `any` dan tidak ada query D1 baru atau migrasi SQL baru.
    7. Siapkan verifikasi browser (Desktop & Mobile `390px`) untuk `/verify 13`: pastikan klik **Rekap WA** pada shift `VERIFIED` membuka `https://wa.me/?text=...` dengan isi pratinjau lengkap dan klik **Salin Teks** menyalin teks yang sama persis ke clipboard dengan toast *"Rekap shift berhasil disalin ke clipboard"*.

    AVOID: Mengabaikan error typecheck/build atau menyisakan file sementara test di root repo.
  </action>
  <verify>npm run typecheck; npm run typecheck:functions; npm run test:printer; npm run build</verify>
  <done>
    Seluruh typecheck, unit test, dan Vite production build lulus dengan exit code 0 dan 0 tipe `any`.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run typecheck`, `npm run typecheck:functions`, `npm run test:printer`, `tests/whatsappShiftRecap.test.ts`, dan `npm run build` semuanya lulus (exit code 0).
- [ ] Zero extra D1 cost, tanpa migrasi SQL, tanpa endpoint baru, dan tanpa API WhatsApp pihak ketiga.
- [ ] Tombol **Rekap WA** dan **Salin Teks** hanya muncul untuk `PENGAWAS` & `ADMIN` pada shift `VERIFIED` (dan banner cepat pasca-verifikasi) serta bebas horizontal overflow pada Mobile `390px` maupun Desktop `1440px`.
</verification>

<success_criteria>
- All tasks verified
- Must-haves confirmed
</success_criteria>
