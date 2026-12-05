# Phase 11 Summary: Cetak Ulang Karcis (Reprint) dengan Label DUPLIKAT

## Status
✅ **Complete** (Unit tests, local D1 migration, typecheck, functions typecheck, and Vite production build verified)

## What Was Built
1. **Template Cetak ESC/POS & Browser Print (`11-1-PLAN.md`)**
   - `src/utils/escposBuilder.ts`: Menambahkan `isReprint?: boolean` dan `reprintTime?: string` pada `EscPosTicketPayload`. Saat `isReprint === true`, mencetak baris rata tengah Bold `*** [CETAK ULANG / DUPLIKAT] ***` tepat di bawah `KARCIS PARKIR RESMI` dan `Dicetak ulang: <reprintTime>` di bagian atas footer, dengan tetap mempertahankan Hero Block 6 digit (`ESC_POS_TRIPLE_SIZE_ON`) untuk kertas `58mm` & `80mm` (dipakai bersama oleh WebUSB, Web Bluetooth, dan RawBT Android).
   - `src/lib/printer.ts`: Memperbarui `buildBrowserPrintReceiptHtml` (`@media print`) untuk merender `.reprint-badge` (`[CETAK ULANG / DUPLIKAT]`) dan `.reprint-time` (`Dicetak ulang: ...`) secara konsisten saat `isReprint === true`.
   - `tests/escposRawbt.test.ts`: Menambahkan pengujian `isReprint: false` vs `isReprint: true` pada `58mm` dan `80mm` untuk `buildEscPosTicket` maupun `buildBrowserPrintReceiptHtml`.

2. **Audit Ringan D1 & UI Daftar SEDANG PARKIR (`11-2-PLAN.md`)**
   - `migrations/0006_add_reprint_count.sql` (diterapkan ke D1 lokal `nomor-parkir-db`): Menambahkan kolom `reprint_count INTEGER NOT NULL DEFAULT 0` pada `parking_transactions`.
   - `src/types/domain.ts` & `src/lib/api.ts`: Menambahkan `reprint_count?: number`, `ReprintParkingPayload`, `ReprintParkingResponse`, dan `api.parking.reprint`.
   - `functions/api/parking/reprint.ts`: Endpoint `POST /api/parking/reprint` (RBAC `ADMIN`, `PENGAWAS`, `PETUGAS`) yang menjalankan tepat 1 query write `UPDATE parking_transactions SET reprint_count = reprint_count + 1 WHERE id = ? AND status = 'PARKED'`.
   - `src/pages/PosWorkspacePage.tsx`: Menambahkan tombol **Cetak Ulang** di tabel Desktop (ikon printer + tooltip `"Cetak Ulang Karcis"`) dan Card List Mobile Android (tombol kompak `"Cetak Ulang"`), toast notifikasi cepat `"Mencetak ulang karcis ... [DUPLIKAT]..."`, cooldown 2 detik per transaksi, cetak 100% lokal/offline tanpa membuat transaksi baru, dan pemanggilan *fire-and-forget* `api.parking.reprint` saat online.

## Verification Evidence
- `npx wrangler d1 migrations apply nomor-parkir-db --local`: `0006_add_reprint_count.sql` ✅
- `npm run test:printer`: 8/8 tests passed (including `58mm` & `80mm` reprint ESC/POS and Browser Print tests)
- `npm run typecheck`: exit code 0 (0 `any` types)
- `npm run typecheck:functions`: exit code 0
- `npm run build`: exit code 0 (`vite build` + PWA `generateSW`)
