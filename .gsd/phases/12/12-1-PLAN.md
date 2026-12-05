---
phase: 12
plan: 1
wave: 1
depends_on: []
files_modified:
  - src/utils/parkingDuration.ts
  - tests/parkingDuration.test.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "`OVERNIGHT_THRESHOLD_MS` bernilai tepat `24 * 60 * 60 * 1000` (86.400.000 ms)."
    - "`isOvernightParked` mengembalikan `false` pada durasi `23 jam 59 menit` atau tanggal tidak valid, dan mengembalikan `true` pada `>= 24 jam` (`24 jam 0 menit`, `24 jam 1 menit`, `50 jam`)."
    - "`formatParkedDuration` memformat durasi dalam Bahasa Indonesia yang ringkas (`45 mnt`, `5 jam 20 mnt`, `2 hr 2 jam`, serta `'-'` untuk tanggal tidak valid)."
    - "`formatEntryDateTimeShort` menampilkan `HH.mm` jika masih di hari kalender yang sama dan `DD/MM HH.mm` jika berbeda hari, sedangkan `formatEntryDateTimeFull` selalu menampilkan `DD/MM HH:mm`."
  artifacts:
    - "src/utils/parkingDuration.ts mengekspor `OVERNIGHT_THRESHOLD_MS`, `isOvernightParked`, `formatParkedDuration`, `formatEntryDateTimeShort`, dan `formatEntryDateTimeFull`"
    - "tests/parkingDuration.test.ts menguji seluruh batas waktu dan format durasi/tanggal"
---

# Plan 12.1: Helper Durasi Parkir Murni & Unit Test

<objective>
Membangun utilitas perhitungan durasi parkir murni di sisi browser (`src/utils/parkingDuration.ts`) beserta unit test otomatis (`tests/parkingDuration.test.ts`) agar deteksi kendaraan menginap (`> 24 jam`) dan pemformatan durasi/waktu masuk berjalan konsisten tanpa query D1 tambahan maupun tipe `any`.

Purpose: Menyediakan sumber kebenaran tunggal (single source of truth) untuk logika ambang batas 24 jam dan tampilan durasi di Pos Parkir maupun Manajemen Shift.
Output: `src/utils/parkingDuration.ts` dan `tests/parkingDuration.test.ts`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `src/pages/PosWorkspacePage.tsx`
- `tests/escposRawbt.test.ts`
</context>

<tasks>

<task type="auto">
  <name>Buat helper durasi parkir murni src/utils/parkingDuration.ts</name>
  <files>
    src/utils/parkingDuration.ts
  </files>
  <action>
    Buat file `src/utils/parkingDuration.ts` dengan TypeScript ketat (0 `any`, fungsi murni tanpa side-effect atau API call):
    1. Ekspor konstanta:
       `export const OVERNIGHT_THRESHOLD_MS = 24 * 60 * 60 * 1000;`
    2. Ekspor `isOvernightParked(entryTime: string, nowMs: number = Date.now()): boolean`:
       - Parse `const entryMs = new Date(entryTime).getTime();`.
       - Jika `Number.isNaN(entryMs)` atau `!Number.isFinite(nowMs)`, kembalikan `false`.
       - Kembalikan `nowMs - entryMs >= OVERNIGHT_THRESHOLD_MS`.
    3. Ekspor `formatParkedDuration(entryTime: string, nowMs: number = Date.now()): string`:
       - Parse `const entryMs = new Date(entryTime).getTime();`.
       - Jika `Number.isNaN(entryMs)` atau `!Number.isFinite(nowMs)`, kembalikan `'-'`.
       - `const diffMs = Math.max(0, nowMs - entryMs);`
       - `const totalMinutes = Math.floor(diffMs / 60_000);`
       - Jika `totalMinutes < 60`, kembalikan `${totalMinutes} mnt`.
       - Jika `totalMinutes < 24 * 60`: hitung `hours = Math.floor(totalMinutes / 60)` dan `mins = totalMinutes % 60`; kembalikan `mins === 0 ? `${hours} jam` : `${hours} jam ${mins} mnt``.
       - Jika `totalMinutes >= 24 * 60`: hitung `days = Math.floor(totalMinutes / (24 * 60))` dan `hours = Math.floor((totalMinutes % (24 * 60)) / 60)`; kembalikan `hours === 0 ? `${days} hr` : `${days} hr ${hours} jam``.
    4. Ekspor `formatEntryDateTimeShort(entryTime: string, nowMs: number = Date.now()): string`:
       - Parse `entryDate = new Date(entryTime)`; jika `Number.isNaN(entryDate.getTime())`, kembalikan `entryTime`.
       - Bandingkan tahun, bulan, dan tanggal lokal antara `entryDate` dan `new Date(nowMs)`.
       - Format jam `HH.mm` (2 digit jam dan menit dengan pemisah titik `.`) dan tanggal `DD/MM`.
       - Jika hari yang sama: kembalikan `${hh}.${mm}`; jika lintas hari: kembalikan `${dd}/${mo} ${hh}.${mm}`.
    5. Ekspor `formatEntryDateTimeFull(entryTime: string): string`:
       - Parse `entryDate = new Date(entryTime)`; jika `Number.isNaN(entryDate.getTime())`, kembalikan `entryTime`.
       - Selalu kembalikan `${dd}/${mo} ${hh}:${mm}` untuk banner detail pembayaran keluar.

    AVOID: Menggunakan tipe `any`, melakukan request jaringan, atau membiarkan `NaN` bocor ke string UI saat `entryTime` tidak valid.
  </action>
  <verify>npm run typecheck</verify>
  <done>
    `src/utils/parkingDuration.ts` terkompilasi tanpa error (`npm run typecheck`) dan mengekspor kelima simbol dengan tipe ketat.
  </done>
</task>

<task type="auto">
  <name>Buat unit test otomatis tests/parkingDuration.test.ts</name>
  <files>
    tests/parkingDuration.test.ts
  </files>
  <action>
    Buat file `tests/parkingDuration.test.ts` menggunakan `node:test` dan `node:assert/strict` (selaras dengan `tests/escposRawbt.test.ts`):
    1. Uji `OVERNIGHT_THRESHOLD_MS === 86_400_000`.
    2. Uji `23 jam 59 menit` -> `isOvernightParked === false`, `formatParkedDuration === '23 jam 59 mnt'`.
    3. Uji `24 jam 0 menit` -> `isOvernightParked === true`, `formatParkedDuration === '1 hr'`.
    4. Uji `24 jam 1 menit` -> `isOvernightParked === true`, `formatParkedDuration === '1 hr'`.
    5. Uji `50 jam` -> `isOvernightParked === true`, `formatParkedDuration === '2 hr 2 jam'`.
    6. Uji `45 menit` -> `formatParkedDuration === '45 mnt'`.
    7. Uji tanggal tidak valid (`'invalid-date'`) -> `isOvernightParked === false`, `formatParkedDuration === '-'`, `formatEntryDateTimeShort === 'invalid-date'`.
    8. Uji `formatEntryDateTimeShort` pada tanggal lokal yang sama (menghasilkan `HH.mm` tanpa `DD/MM`) vs lintas hari (menghasilkan `DD/MM HH.mm`), serta `formatEntryDateTimeFull` selalu menghasilkan `DD/MM HH:mm`.

    AVOID: Bergantung pada `Date.now()` saat eksekusi tes (gunakan `nowMs` deterministik pada semua assertion agar tes tidak pernah flaky).
  </action>
  <verify>npx esbuild tests/parkingDuration.test.ts --bundle --platform=node --format=esm --outfile=.tmp-parking-duration-test.mjs; node .tmp-parking-duration-test.mjs; Remove-Item .tmp-parking-duration-test.mjs -ErrorAction SilentlyContinue; npm run typecheck</verify>
  <done>
    Seluruh unit test di `tests/parkingDuration.test.ts` lulus 100% dan `npm run typecheck` exit code 0.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `src/utils/parkingDuration.ts` mengimplementasikan seluruh fungsi helper durasi murni tanpa `any`.
- [ ] `tests/parkingDuration.test.ts` lulus untuk kasus `23j59m` (`false`), `24j1m` (`true`), `50j` (`2 hr 2 jam`), `< 1 jam`, dan tanggal tidak valid.
- [ ] `npm run typecheck` lulus tanpa error.
</verification>

<success_criteria>
- All tasks verified
- Must-haves confirmed
</success_criteria>
