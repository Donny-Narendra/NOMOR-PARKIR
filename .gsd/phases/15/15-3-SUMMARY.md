---
phase: 15
plan: 3
completed_at: 2026-12-10T16:51:32+07:00
duration_minutes: 8
---

# Summary: Plan 15.3 — Pengaturan Denda di Master Tarif, Log Audit (`LOST_TICKET` & `DOWNGRADE`), Modal Scan QR & Modal Karcis Hilang

## Results
- 3 tasks completed atomically (`0a73575`, `106f494`, `7f58e01`)
- All plan verifications (`npm run typecheck` and `npm run build`) passed with exit code 0 and zero `any` types

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Tambahkan kartu Denda Karcis Hilang di Master Tarif (`ADMIN`) dan perbarui Log Audit + Export Excel untuk 4 kategori | `0a73575` | ✅ |
| 2 | Install `jsqr` dan buat komponen kamera pemindai QR 100% lokal/offline `QrScannerModal.tsx` | `106f494` | ✅ |
| 3 | Buat modal Proses Karcis Hilang `LostTicketModal.tsx` responsif dengan verifikasi STNK, shortcut `1`–`4`, denda, & opsi cetak struk | `7f58e01` | ✅ |

## Deviations Applied
None — executed as planned.

## Files Changed
- `package.json`, `package-lock.json` - Menambahkan dependensi lokal `jsqr` (`^1.4.0`) beserta deklarasi tipe TypeScript bawaannya untuk fallback pemindaian QR offline.
- `src/components/settings/VehicleRatesTab.tsx` - Menambahkan kartu ringkas **"Tarif Denda Karcis Hilang (Rp)"** khusus `userRole === 'ADMIN'` yang memuat nilai awal dari `api.settings.get()` (dengan fallback cache `loadCachedLostTicketFine()`), memvalidasi input bilangan bulat `0`–`10.000.000` (`min={0}`, `step={1000}`, `inputMode="numeric"`), menyimpan perubahan ke `api.settings.update({ lost_ticket_fine })` + sinkronisasi cache lokal, serta menampilkan banner sukses/error responsif.
- `src/components/audit/ExceptionAuditTab.tsx` - Memperbarui dropdown filter `actionType` agar mencakup `ALL`, `CANCELLED`, `VIP`, `LOST_TICKET`, dan `DOWNGRADE`; menambahkan helper `getActionBadge(actionType)` (`BATAL` Merah, `VIP` Ungu, `KARCIS HILANG` Amber, `TURUN KATEGORI` Oranye) yang dipakai seragam di Mobile Card List (`< md`) dan Desktop Table (`md:`); serta menampilkan kartu ringkas `Karcis Hilang` & `Turun Kategori` apabila jumlahnya `> 0`.
- `src/utils/exportAuditExceptionsXlsx.ts` - Menambahkan helper `formatActionTypeLabel` untuk memetakan semua 4 kategori `ExceptionActionType`, menambahkan baris ringkasan `Total Karcis Hilang (LOST_TICKET)` dan `Total Turun Kategori (DOWNGRADE)` pada sheet `Ringkasan Audit`, dan memperbarui nama file unduhan menjadi `log-audit-pengecualian-${billingMonth}.xlsx`.
- `src/components/QrScannerModal.tsx` - Komponen modal pemindai QR kamera belakang (`facingMode: { ideal: 'environment' }`) dengan prioritas `BarcodeDetector` native (interface lokal ketat tanpa `any`) dan fallback lokal `jsQR` pada `<canvas>` tersembunyi via `requestAnimationFrame` (throttled `150ms`), ekstraksi 6 digit nomor karcis (`/^[1-9][1-9]\d{4}$/` / `/\b([1-9][1-9]\d{4})\b/`), indikator mode (`Native Scanner` vs `Local QR Fallback`), bingkai bidik kontras tinggi, penanganan error izin/perangkat kamera, dan pembersihan penuh seluruh `MediaStreamTrack` + `cancelAnimationFrame` saat deteksi berhasil, modal ditutup, atau unmount.
- `src/components/LostTicketModal.tsx` - Komponen modal **"Proses Karcis Hilang"** bernuansa Amber (`border-amber-200 bg-amber-50`) dengan banner SOP wajib periksa STNK & KTP/SIM, input wajib plat nomor uppercase (`3`–`20` karakter) dan catatan identitas (`>= 3` karakter), grid `grid-cols-2` pilihan jenis kendaraan dengan dukungan shortcut keyboard `1`–`4` di luar input teks, ringkasan tarif otomatis + checkbox **"Kenakan Denda Karcis Hilang"** (default aktif jika `lostTicketFine > 0`), metode bayar khusus `CASH` / `QRIS` (tanpa opsi `VIP`), checkbox cetak struk bukti pembayaran karcis hilang, dan validasi shift aktif.

## Verification
- `npm run typecheck` (`tsc --noEmit`): ✅ Passed (exit code 0)
- `npm run build` (`tsc --noEmit && vite build`): ✅ Passed (exit code 0, Vite + PWA precache build succeeded)
- `Select-String ... -Pattern "\bany\b"` pada `VehicleRatesTab.tsx`, `ExceptionAuditTab.tsx`, `exportAuditExceptionsXlsx.ts`, `QrScannerModal.tsx`, dan `LostTicketModal.tsx`: ✅ Passed (0 kemunculan `any`)
- `git diff --name-only f6e549d..HEAD`: ✅ Passed (hanya file target Plan 15.3 beserta `package-lock.json`)

## Deferred
- Uji visual responsif (`390px`, `768px`, `1440px`) di browser dan integrasi `QrScannerModal` + `LostTicketModal` ke `PosWorkspacePage.tsx` dijadwalkan pada Wave 3 (`15-4-PLAN.md`) dan verifikasi penuh Phase 15 (`/verify 15`).
