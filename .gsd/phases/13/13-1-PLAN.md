---
phase: 13
plan: 1
wave: 1
depends_on: []
files_modified:
  - src/utils/whatsappShiftRecap.ts
  - tests/whatsappShiftRecap.test.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "`formatRupiahId` memformat angka bulat secara deterministik dengan pemisah titik ribuan Indonesia tanpa NBSP (`850000` -> `Rp 850.000`, `-5000` -> `-Rp 5.000`, `0` -> `Rp 0`)."
    - "`buildShiftRecapText` menghasilkan teks markdown WhatsApp (`*tebal*`) berisi Header (tempat wisata fallback `NOMOR-PARKIR`, tanggal, jam buka–tutup, petugas, status + pengawas verifikator), Ringkasan Keuangan (saldo kas awal, tunai sistem, tunai fisik, selisih berlabel `COCOK`/`KURANG`/`LEBIH`, total QRIS statis, `*Total Pendapatan (Tunai Sistem + QRIS)*`), Audit Pengecualian (`vip_count` & `cancelled_count ?? 0`), serta baris `Catatan` hanya jika `notes` tidak kosong."
    - "`buildWhatsAppShareUrl` menghasilkan `https://wa.me/?text=${encodeURIComponent(text)}` yang menjaga karakter `&`, `+`, dan baris baru (`\\n`) tetap utuh saat di-decode."
    - "`openWhatsAppRecap` membuka URL WhatsApp resmi via `window.open(..., '_blank', 'noopener,noreferrer')`, dan `copyRecapToClipboard` menggunakan `navigator.clipboard.writeText(text)` dengan fallback aman."
  artifacts:
    - "src/utils/whatsappShiftRecap.ts mengekspor `ShiftRecapInput`, `formatRupiahId`, `buildShiftRecapText`, `buildWhatsAppShareUrl`, `openWhatsAppRecap`, dan `copyRecapToClipboard`"
    - "tests/whatsappShiftRecap.test.ts menguji format Rupiah, selisih kas negatif/nol/positif/null, VIP & pembatalan, fallback placeName, catatan kondisional, dan keamanan encodeURIComponent"
---

# Plan 13.1: Helper Formatter Pesan WhatsApp & Unit Test

<objective>
Membangun utilitas murni formatter rekap tutup shift WhatsApp di sisi browser (`src/utils/whatsappShiftRecap.ts`) beserta unit test otomatis (`tests/whatsappShiftRecap.test.ts`) agar ringkasan shift `VERIFIED` dapat dibagikan ke WhatsApp (`https://wa.me/?text=...`) atau disalin ke clipboard secara konsisten tanpa API pihak ketiga, tanpa query D1 tambahan, dan tanpa tipe `any`.

Purpose: Menyediakan sumber kebenaran tunggal untuk format pesan rekap shift WhatsApp dan utilitas berbagi/salin di `ShiftsPage`.
Output: `src/utils/whatsappShiftRecap.ts` dan `tests/whatsappShiftRecap.test.ts`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `src/lib/printer.ts`
- `tests/parkingDuration.test.ts`
</context>

<tasks>

<task type="auto">
  <name>Buat helper murni formatter & share WhatsApp src/utils/whatsappShiftRecap.ts</name>
  <files>
    src/utils/whatsappShiftRecap.ts
  </files>
  <action>
    Buat file `src/utils/whatsappShiftRecap.ts` dengan TypeScript ketat (0 `any`, fungsi murni tanpa request API):
    1. Ekspor interface `ShiftRecapInput` yang kompatibel langsung dengan `ShiftRecord` (`src/types/domain.ts`):
       - `id: number | string;`
       - `user_full_name: string;`
       - `opened_at: string;`
       - `closed_at: string | null;`
       - `opening_cash: number;`
       - `expected_cash: number;`
       - `actual_cash: number | null;`
       - `expected_qris: number;`
       - `vip_count: number;`
       - `status: 'OPEN' | 'CLOSED' | 'VERIFIED';`
       - `verified_by_name: string | null;`
       - `notes: string | null;`
       - `cancelled_count?: number;`
    2. Ekspor `formatRupiahId(amount: number): string`:
       - Bulatkan aman `const rounded = Math.trunc(Number.isFinite(amount) ? amount : 0);`
       - Format bagian absolut dengan regex titik ribuan (`Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')`) agar hasilnya deterministik (`Rp 850.000`, `-Rp 5.000`, `Rp 0`) tanpa karakter NBSP (`\u00A0`) dari `Intl.NumberFormat`.
    3. Buat helper internal deterministik untuk tanggal & jam WIB dari ISO string (`opened_at` dan `closed_at`), misal `DD/MM/YYYY` (atau `DD MMM YYYY`) dan `HH:mm – HH:mm WIB` (tampilkan `-` jika `closed_at === null`).
    4. Ekspor `buildShiftRecapText(shift: ShiftRecapInput, placeName: string): string`:
       - Resolve `const resolvedPlaceName = placeName.trim() || 'NOMOR-PARKIR';`.
       - Susun teks rapi dengan format markdown WhatsApp (`*tebal*`):
         * Header: `*REKAP TUTUP SHIFT PARKIR*`, `*${resolvedPlaceName}*`, Tanggal, Jam Shift (`buka – tutup`), Petugas (`shift.user_full_name`), Status (`shift.status` + `(Verifikator: ${shift.verified_by_name})` bila `verified_by_name` terisi).
         * Ringkasan Keuangan:
           - Saldo Kas Awal: `formatRupiahId(shift.opening_cash)`
           - Tunai Sistem: `formatRupiahId(shift.expected_cash)`
           - Tunai Fisik: `shift.actual_cash !== null ? formatRupiahId(shift.actual_cash) : '-'`
           - Selisih Kas: hitung `diff = shift.actual_cash !== null ? shift.actual_cash - shift.expected_cash : null`:
             * `diff === null` -> `'-'`
             * `diff === 0` -> `'Rp 0 (COCOK)'`
             * `diff < 0` -> `` `${formatRupiahId(diff)} (KURANG)` `` (contoh `-Rp 5.000 (KURANG)`)
             * `diff > 0` -> `` `+${formatRupiahId(diff)} (LEBIH)` `` (contoh `+Rp 10.000 (LEBIH)`)
           - Total QRIS Statis: `formatRupiahId(shift.expected_qris)`
           - `*Total Pendapatan (Tunai Sistem + QRIS): ${formatRupiahId(shift.expected_cash + shift.expected_qris)}*`
         * Audit Pengecualian:
           - Karcis VIP/Gratis: `${shift.vip_count} karcis`
           - Karcis Dibatalkan: `${shift.cancelled_count ?? 0} karcis`
         * Catatan Pengawas/Shift:
           - Tambahkan baris `*Catatan:* ${shift.notes.trim()}` HANYA jika `shift.notes && shift.notes.trim().length > 0`. Jika kosong/null, jangan sisipkan baris kosong ekstra atau teks placeholder.
    5. Ekspor `buildWhatsAppShareUrl(text: string): string`:
       - Kembalikan `` `https://wa.me/?text=${encodeURIComponent(text)}` ``.
    6. Ekspor `openWhatsAppRecap(text: string): void`:
       - Panggil `window.open(buildWhatsAppShareUrl(text), '_blank', 'noopener,noreferrer')`.
    7. Ekspor `copyRecapToClipboard(text: string): Promise<boolean>`:
       - Jika `typeof navigator !== 'undefined' && navigator.clipboard?.writeText`, coba `await navigator.clipboard.writeText(text)` dan kembalikan `true`.
       - Jika gagal/tidak tersedia (mis. konteks non-HTTPS tertentu), fallback aman via `document.createElement('textarea')` + `document.execCommand('copy')` di dalam `try/catch`; kembalikan `false` jika tetap gagal.

    AVOID: Menggunakan tipe `any`, memanggil API eksternal atau endpoint D1, memakai `Intl.NumberFormat` yang menyisipkan `\u00A0` (NBSP), atau menyisipkan baris catatan kosong saat `notes` null/whitespace.
  </action>
  <verify>npm run typecheck</verify>
  <done>
    `src/utils/whatsappShiftRecap.ts` terkompilasi tanpa error (`npm run typecheck`), bebas `any`, dan mengekspor seluruh tipe & helper yang dispesifikasikan.
  </done>
</task>

<task type="auto">
  <name>Buat unit test otomatis tests/whatsappShiftRecap.test.ts</name>
  <files>
    tests/whatsappShiftRecap.test.ts
  </files>
  <action>
    Buat file `tests/whatsappShiftRecap.test.ts` menggunakan `node:test` dan `node:assert/strict` (selaras dengan `tests/parkingDuration.test.ts`):
    1. Uji `formatRupiahId`: `850000` -> `'Rp 850.000'`, `0` -> `'Rp 0'`, `-5000` -> `'-Rp 5.000'`.
    2. Uji `buildShiftRecapText` untuk selisih kas negatif (`actual_cash` lebih kecil `5000` dari `expected_cash`): memastikan string memuat `Rp 850.000`, `-Rp 5.000 (KURANG)`, `Total Pendapatan (Tunai Sistem + QRIS)`, `vip_count`, dan `cancelled_count`.
    3. Uji `buildShiftRecapText` untuk selisih nol -> memuat `Rp 0 (COCOK)`, selisih positif -> memuat `+Rp 10.000 (LEBIH)`, serta `actual_cash: null` -> memuat `-`.
    4. Uji `cancelled_count: undefined` -> tercetak `0 karcis` dan `placeName: '   '` -> fallback ke `*NOMOR-PARKIR*`.
    5. Uji `notes`: baris catatan muncul ketika `notes: 'Laci pas & aman'` dan tidak muncul ketika `notes: null` atau `notes: '   '`.
    6. Uji `buildWhatsAppShareUrl`: berikan pesan yang mengandung `&`, `+`, dan baris baru (`\n`), verifikasi URL diawali `https://wa.me/?text=`, mengandung `%26`, `%2B`, dan `%0A` (tidak mentah `&`/`+`), serta `decodeURIComponent(url.replace('https://wa.me/?text=', '')) === message`.

    AVOID: Memakai `window` global langsung di test Node.js (uji fungsi murni `formatRupiahId`, `buildShiftRecapText`, dan `buildWhatsAppShareUrl`).
  </action>
  <verify>npx esbuild tests/whatsappShiftRecap.test.ts --bundle --platform=node --format=esm --outfile=.tmp-wa-recap-test.mjs; node .tmp-wa-recap-test.mjs; Remove-Item .tmp-wa-recap-test.mjs -ErrorAction SilentlyContinue; npm run typecheck</verify>
  <done>
    Seluruh unit test di `tests/whatsappShiftRecap.test.ts` lulus 100% dan `npm run typecheck` exit code 0.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `src/utils/whatsappShiftRecap.ts` mengimplementasikan seluruh tipe & fungsi helper WhatsApp tanpa `any`.
- [ ] `tests/whatsappShiftRecap.test.ts` lulus untuk format Rupiah (`Rp 850.000`), selisih kas (`COCOK`, `KURANG`, `LEBIH`), `vip_count` & `cancelled_count`, catatan kondisional, dan encoding `encodeURIComponent` (`&`, `+`, `\n`).
- [ ] `npm run typecheck` lulus tanpa error.
</verification>

<success_criteria>
- All tasks verified
- Must-haves confirmed
</success_criteria>
