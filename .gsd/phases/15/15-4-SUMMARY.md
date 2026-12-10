---
phase: 15
plan: 4
completed_at: 2026-12-10T16:58:24+07:00
duration_minutes: 7
---

# Summary: Plan 15.4 — Upgrade Workspace Pos Keluar Hybrid (`PosWorkspacePage.tsx`, `OfflineClaimModal.tsx` & `App.tsx`)

## Results
- 3 tasks completed atomically (`704c093`, `7a0920a`, `b57f9fa`)
- All plan compile/build verifications (`npm run typecheck`, `npm run typecheck:functions`, and `npm run build`) passed with exit code 0 and zero `any` types

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Buat `OfflineClaimModal.tsx` dan hubungkan `userRole`, Scan QR, Karcis Hilang, & Indikator Pasif Dispenser | `704c093` | ✅ |
| 2 | Tambahkan badge asal karcis, filter Dispenser, dan aksi massal Bersihkan Karcis Iseng | `7a0920a` | ✅ |
| 3 | Upgrade Panel Pembayaran Keluar (Opsi A `1`–`4`, Anti-Downgrade, Pecahan Uang, QRIS Kontras, & Banner Klaim Offline) | `b57f9fa` | ✅ |

## Deviations Applied
- **Reused canonical lost-ticket fine cache helper**: `PosWorkspacePage.tsx` uses `loadCachedLostTicketFine()` and `saveCachedLostTicketFine()` from `src/utils/dispenserConfig.ts` (key `nomor_parkir_lost_ticket_fine_cache`) instead of introducing a separate `nomor_parkir_lost_ticket_fine_v1` `localStorage` key, so offline cache reads stay synchronized with `VehicleRatesTab.tsx` and `DispenserKioskPage.tsx`.
- **Shared tender & QRIS UI helpers inside `OfflineClaimModal.tsx`**: Exported `CashTenderCalculator`, `QrisContrastCard`, and `VIP_REASONS` from `src/components/OfflineClaimModal.tsx` and imported them into `src/pages/PosWorkspacePage.tsx` to eliminate duplicate cash-denomination/change and high-contrast QRIS markup while keeping edits strictly inside `files_modified`.

## Files Changed
- `src/components/OfflineClaimModal.tsx` - Komponen modal **"Proses Karcis Dispenser Manual"** dengan tampilan nomor karcis 6 digit besar (`font-mono-tabular`), indikator mode online vs offline (`Antrean Sync`), grid `grid-cols-2` pilihan jenis kendaraan (`1`–`4` + shortcut keyboard `1`–`4` dan `Ctrl/Alt+Enter`), pilihan metode bayar `Tunai` / `QRIS` / `VIP` (+ select alasan VIP wajib), serta ekspor komponen bersama `CashTenderCalculator` (tombol cepat `Uang Pas`, `Rp 10.000`, `Rp 20.000`, `Rp 50.000`, `Rp 100.000`, input numerik `Uang Diterima`, dan kotak **Kembalian** `font-mono font-bold text-2xl` hijau/merah) dan `QrisContrastCard` (`bg-[#0F172A] text-white border-2 border-[#2563EB]`, `SIAP SCAN QRIS`, nominal `text-2xl sm:text-3xl`).
- `src/App.tsx` - Meneruskan prop `userRole={user.role}` ke `<PosWorkspacePage ... />`.
- `src/pages/PosWorkspacePage.tsx` - Mengintegrasikan **Hybrid Exit Workspace** penuh:
  - Muat `lostTicketFine` 1x saat mount (`api.settings.get()` -> `saveCachedLostTicketFine()`, zero polling).
  - Indikator pasif header Panel Keluar `"Dispenser terakhir cetak: HH.mm WIB"` dihitung via `useMemo` dari `parkedList` hari ini (0 query tambahan).
  - Input pencarian `F2` dengan deteksi otomatis 6 digit (`/^[1-9][1-9]\d{4}$/`) maupun tombol `Enter` yang langsung memilih transaksi dan memindahkan fokus ke panel pembayaran, plus tombol **"Scan QR"** (`QrScannerModal`) di sisi kanan input `F2`.
  - Tombol Amber **"Karcis Hilang"** (`LostTicketModal`) di header Panel Keluar yang memanggil `api.parking.lostTicket(...)`, menghapus karcis dispenser yang dicocokkan dari `parkedList` dan `offlineDb.local_parked`, memperbarui `activeShift`, dan mencetak struk bukti via `dispatchTicketPrint` bila dipilih.
  - Badge asal karcis seragam di Tabel Desktop & Card List Mobile (`Petugas` vs `Dispenser` + `Belum Pilih Jenis`), filter pill **`Dispenser ({dispenserCount})`**, dan checkbox multi-pilih khusus `entry_source === 'DISPENSER'` + tombol **"Bersihkan Karcis Iseng"** + dialog konfirmasi untuk `PENGAWAS` & `ADMIN` (tersembunyi untuk `PETUGAS`).
  - Panel Pembayaran Keluar dengan grid wajib `2x2` `[1]`–`[4]` untuk Dispenser Opsi A (`vehicle_type_id === null`), tombol **"Ubah Jenis"** + badge hijau `Upgrade Kategori` + peringatan oranye & input wajib `Alasan Penurunan Kategori` saat downgrade (`< 3` karakter menonaktifkan submit), shortcut keyboard `1`–`4` kontekstual (Entry vs Exit Opsi A/Edit) & `Ctrl+Enter` / `Alt+Enter`, `CashTenderCalculator`, `QrisContrastCard`, penerusan `vehicle_type_id` & `downgrade_reason` ke `api.parking.exit()` dan `offlineDb.sync_queue` (`PARKING_EXIT`), serta banner **"Proses Karcis Dispenser Manual"** (`OfflineClaimModal` -> online `api.parking.exitOfflineClaim` / offline `offlineDb.sync_queue` `OFFLINE_CLAIM` dengan `idempotencyKey: offline-claim:${claimId}`).

## Verification
- `npm run typecheck` (`tsc --noEmit`): ✅ Passed (exit code 0)
- `npm run typecheck:functions` (`tsc --noEmit -p tsconfig.functions.json`): ✅ Passed (exit code 0)
- `npm run build` (`tsc --noEmit && vite build`): ✅ Passed (exit code 0, Vite + PWA precache build succeeded)
- `Select-String -Path "src\components\OfflineClaimModal.tsx","src\pages\PosWorkspacePage.tsx","src\App.tsx" -Pattern "\bany\b"`: ✅ Passed (0 kemunculan `any`)
- `Select-String -Path "src\components\OfflineClaimModal.tsx","src\pages\PosWorkspacePage.tsx","src\App.tsx" -Pattern "setInterval"`: ✅ Passed (hanya 1 timer jam lokal `60_000 ms` `setNowMs(Date.now())`, 0 API polling)
- `git diff --name-only d87129b..HEAD`: ✅ Passed (`src/App.tsx`, `src/components/OfflineClaimModal.tsx`, `src/pages/PosWorkspacePage.tsx`)

## Deferred
- Uji empiris end-to-end D1 lokal (`wrangler`: Opsi A exit, Anti-Downgrade 400/200, `exit-offline-claim` + `sync/batch` `skipped_already_claimed`, `lost-ticket`) serta verifikasi visual responsif browser pada `390px`, `768px`, dan `1440px` + network idle 60 detik dijadwalkan pada tahap verifikasi Phase 15 (`/verify 15`).
