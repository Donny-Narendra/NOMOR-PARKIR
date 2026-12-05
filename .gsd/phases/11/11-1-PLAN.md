---
phase: 11
plan: 1
wave: 1
depends_on: []
files_modified:
  - src/utils/escposBuilder.ts
  - src/lib/printer.ts
  - tests/escposRawbt.test.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "ESC/POS byte builder menghasilkan baris rata tengah Bold `*** [CETAK ULANG / DUPLIKAT] ***` di bawah `KARCIS PARKIR RESMI` dan `Dicetak ulang: DD/MM HH:mm` di atas footer hanya ketika `isReprint === true`."
    - "Browser Print HTML (`@media print`) menampilkan badge tebal rata tengah `[CETAK ULANG / DUPLIKAT]` di bawah `KARCIS PARKIR RESMI` dan waktu cetak ulang di bagian atas footer hanya ketika `isReprint === true`."
    - "Hero Block Nomor Karcis 6 digit tetap rata tengah berukuran besar (`ESC_POS_TRIPLE_SIZE_ON` di ESC/POS, `30px`/`36px` `white-space: nowrap` di Browser Print) dan tidak merusak tata letak kertas `58mm` maupun `80mm`."
    - "Cetak ulang melalui RawBT (`printViaRawBT`), WebUSB, Web Bluetooth, dan Browser Print bekerja 100% secara lokal/offline tanpa mengubah API builder."
  artifacts:
    - "src/utils/escposBuilder.ts mendukung `isReprint?: boolean` dan `reprintTime?: string` pada `EscPosTicketPayload`"
    - "src/lib/printer.ts memperbarui `buildBrowserPrintReceiptHtml` untuk merender `.reprint-badge` dan `.reprint-time`"
    - "tests/escposRawbt.test.ts menguji `isReprint: false` vs `isReprint: true` pada `58mm` & `80mm` (ESC/POS & Browser Print)"
---

# Plan 11.1: Pembaruan Template Cetak ESC/POS & Browser Print dengan Label DUPLIKAT

<objective>
Menambahkan dukungan penanda cetak ulang (`isReprint?: boolean` dan `reprintTime?: string`) secara konsisten ke builder byte ESC/POS (untuk WebUSB, Web Bluetooth, dan RawBT Android) serta template struk Browser Print (`@media print`) pada kertas `58mm` dan `80mm`, dilengkapi unit test otomatis.

Purpose: Memastikan setiap struk hasil cetak ulang dapat dibedakan secara visual dan audit (`[CETAK ULANG / DUPLIKAT]`) di semua mode printer tanpa merusak Hero Block Nomor Karcis 6 digit.
Output: Pembaruan `src/utils/escposBuilder.ts`, `src/lib/printer.ts`, dan unit test di `tests/escposRawbt.test.ts`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `src/utils/escposBuilder.ts`
- `src/lib/thermalEscPos.ts`
- `src/utils/rawbtPrinter.ts`
- `src/lib/printer.ts`
- `tests/escposRawbt.test.ts`
</context>

<tasks>

<task type="auto">
  <name>Perluas ESC/POS Byte Builder dengan dukungan isReprint dan reprintTime</name>
  <files>
    src/utils/escposBuilder.ts
  </files>
  <action>
    Perbarui `src/utils/escposBuilder.ts` dengan tetap menjaga tipe TypeScript ketat (tanpa `any`):
    1. Tambahkan properti opsional pada interface `EscPosTicketPayload`:
       - `isReprint?: boolean;`
       - `reprintTime?: string;`
    2. Pada fungsi `buildEscPosTicket(ticket, options)`:
       - Jika `ticket.isReprint === true`, tepat di bawah `pushLine(subtitle)` dan di atas `pushLine(doubleDivider)` (sebelum Hero Block `NO. KARCIS`):
         - Pastikan alignment rata tengah (`ESC_POS_ALIGN_CENTER`), nyalakan `ESC_POS_BOLD_ON`, cetak `*** [CETAK ULANG / DUPLIKAT] ***` (tepat 32 karakter sehingga pas di kertas `58mm` 32 kolom dan `80mm` 48 kolom tanpa terpotong), lalu matikan `ESC_POS_BOLD_OFF`.
       - Pada bagian footer (setelah `pushBytes(ESC_POS_ALIGN_CENTER)` dan sebelum loop `wrapTextLines(footerText, width)`):
         - Jika `ticket.isReprint === true` dan `ticket.reprintTime && ticket.reprintTime.trim().length > 0`, cetak garis/teks kecil `Dicetak ulang: ${sanitizeAscii(ticket.reprintTime)}` (dibungkus `wrapTextLines` agar aman untuk lebar `58mm` maupun `80mm`).

    AVOID: Mengubah urutan byte Hero Block (`ESC_POS_ALIGN_CENTER` + `ESC_POS_BOLD_ON` + `ESC_POS_TRIPLE_SIZE_ON` -> `ticketNumber` -> `ESC_POS_NORMAL_SIZE` + `ESC_POS_BOLD_OFF`), mengubah `src/lib/thermalEscPos.ts`, atau memodifikasi `src/utils/rawbtPrinter.ts` karena keduanya sudah meneruskan `EscPosTicketPayload` langsung ke `buildEscPosTicket`.
  </action>
  <verify>npm run typecheck</verify>
  <done>
    `EscPosTicketPayload` memiliki `isReprint?: boolean` dan `reprintTime?: string`, `buildEscPosTicket` mencetak `*** [CETAK ULANG / DUPLIKAT] ***` (Bold) di bawah subjudul serta `Dicetak ulang: ...` di atas footer saat `isReprint === true`, dan `npm run typecheck` lulus tanpa error.
  </done>
</task>

<task type="auto">
  <name>Perbarui template Browser Print (@media print) dengan badge DUPLIKAT</name>
  <files>
    src/lib/printer.ts
  </files>
  <action>
    Perbarui `buildBrowserPrintReceiptHtml(ticket, config)` di `src/lib/printer.ts`:
    1. Jika `ticket.isReprint === true`:
       - Render `<div class="reprint-badge">[CETAK ULANG / DUPLIKAT]</div>` rata tengah dan tebal tepat di bawah `<div class="subtitle">${escapeHtml(subtitle)}</div>` (di atas `.divider-double` Hero Block).
       - Jika `ticket.reprintTime && ticket.reprintTime.trim().length > 0`, render `<div class="reprint-time">Dicetak ulang: ${escapeHtml(ticket.reprintTime.trim())}</div>` di bagian atas `.footer` (tepat sebelum teks `footerMessage`).
    2. Tambahkan CSS ringan di `<style>` pada template HTML:
       - `.reprint-badge { font-size: 11px; font-weight: 700; margin-top: 3px; letter-spacing: 0.04em; }`
       - `.reprint-time { font-size: 10px; margin-bottom: 3px; }`
    3. Pastikan tidak ada tipe `any` dan semua input string melewati `escapeHtml(...)`.

    AVOID: Mengubah `@page { size: ${widthCss} auto; margin: 2mm; }` atau ukuran/layout `.ticket-number` (`30px` di `58mm`, `36px` di `80mm`, `white-space: nowrap`) karena Hero Block Nomor Karcis 6 digit harus tetap identik.
  </action>
  <verify>npm run typecheck</verify>
  <done>
    `buildBrowserPrintReceiptHtml` merender `[CETAK ULANG / DUPLIKAT]` di bawah subjudul dan `Dicetak ulang: ...` di atas footer hanya saat `isReprint === true`, Hero Block 6 digit tetap utuh, dan `npm run typecheck` lulus.
  </done>
</task>

<task type="auto">
  <name>Tambahkan unit test otomatis reprint ESC/POS dan Browser Print</name>
  <files>
    tests/escposRawbt.test.ts
  </files>
  <action>
    Tambahkan kasus uji baru di `tests/escposRawbt.test.ts`:
    1. Uji `buildEscPosTicket` saat `isReprint` tidak diisi dan saat `isReprint: false`:
       - Pastikan hasil decode UTF-8 TIDAK mengandung `CETAK ULANG`, `DUPLIKAT`, maupun `Dicetak ulang:`.
    2. Uji `buildEscPosTicket` saat `isReprint: true` dan `reprintTime: '05/12 10:15'` untuk `58mm` dan `80mm`:
       - Pastikan hasil mengandung `*** [CETAK ULANG / DUPLIKAT] ***` diapit byte `ESC_POS_BOLD_ON` (`0x1B 0x45 0x01`) dan `ESC_POS_BOLD_OFF` (`0x1B 0x45 0x00`), muncul setelah `KARCIS PARKIR RESMI` dan sebelum `NO. KARCIS`.
       - Pastikan hasil mengandung `Dicetak ulang: 05/12 10:15` sebelum pesan footer.
       - Pastikan Hero Block 3x (`ESC_POS_TRIPLE_SIZE_ON`) untuk nomor karcis `110004` tetap utuh.
    3. Uji `buildBrowserPrintReceiptHtml` saat `isReprint: false` vs `isReprint: true` (`58mm` dan `80mm`):
       - Saat `isReprint: false`: tidak mengandung `CETAK ULANG / DUPLIKAT` dan tidak mengandung `Dicetak ulang:`.
       - Saat `isReprint: true` dengan `reprintTime: '05/12 10:15'`: mengandung `[CETAK ULANG / DUPLIKAT]` dan `Dicetak ulang: 05/12 10:15`, sementara `.ticket-number` (`>110004<`) tetap ada.

    AVOID: Mengubah atau melemahkan assertion pada unit test Phase 6 yang sudah ada.
  </action>
  <verify>npm run test:printer; npm run typecheck</verify>
  <done>
    Seluruh unit test di `tests/escposRawbt.test.ts` (lama + skenario reprint `58mm`/`80mm` ESC/POS & Browser Print) dan `npm run typecheck` lulus 100%.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run test:printer` lulus seluruh test case termasuk `isReprint: false` dan `isReprint: true` untuk `58mm` dan `80mm`.
- [ ] `npm run typecheck` lulus tanpa error dan tanpa `any`.
- [ ] Hero Block Nomor Karcis 6 digit tetap utuh di ESC/POS (`0x1D 0x21 0x22`) dan Browser Print (`30px`/`36px`).
</verification>

<success_criteria>
- All tasks verified
- Must-haves confirmed
</success_criteria>
