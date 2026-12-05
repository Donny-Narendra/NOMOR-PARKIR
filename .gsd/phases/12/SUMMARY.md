# Phase 12 Summary: Peringatan Kendaraan Menginap (PARKED > 24 Jam)

## Status
✅ **Complete** (Unit tests, typecheck, functions typecheck, and Vite production build verified)

## What Was Built
1. **Helper Durasi Parkir Murni (`12-1-PLAN.md`)**
   - `src/utils/parkingDuration.ts`: Menambahkan `OVERNIGHT_THRESHOLD_MS` (`86.400.000` ms), `isOvernightParked`, `formatParkedDuration`, `formatEntryDateTimeShort`, dan `formatEntryDateTimeFull` dengan penanganan aman untuk tanggal tidak valid dan 0 `any`.
   - `tests/parkingDuration.test.ts`: Menambahkan 4 test suite untuk batas waktu `23j59m` (`false`), `24j0m`/`24j1m` (`true`), `50j` (`2 hr 2 jam`), `< 1 jam` (`45 mnt`), tanggal invalid, serta format `HH.mm` vs `DD/MM HH.mm`.

2. **UI Pos Parkir & Indikator Pengawas (`12-2-PLAN.md`)**
   - `src/pages/PosWorkspacePage.tsx`:
     - Menambahkan filter pill responsif `Semua ({total})` dan `Menginap >24 Jam ({overnightCount})` dengan aksen Amber dan urutan `entry_time` terlama di paling atas saat filter menginap aktif (bekerja bersama pencarian plat/nomor karcis).
     - Menambahkan timer UI lokal `nowMs` setiap `60_000` ms (`setInterval` + `clearInterval` cleanup) dengan 0 query D1 tambahan dan 0 request `/api/...`.
     - Menambahkan penanda visual Amber (`bg-amber-50/60 border-l-4 border-l-amber-500`) dan badge `Menginap • {durasi}` pada tabel Desktop maupun Card List Mobile, waktu masuk singkat (`formatEntryDateTimeShort`), serta banner info Amber di panel pembayaran keluar.
   - `src/pages/ShiftsPage.tsx` & `src/App.tsx`:
     - Menambahkan banner peringatan Amber 1x baca saat mount (tanpa polling) untuk `ADMIN` & `PENGAWAS` ketika `overnightCount > 0`, dilengkapi tombol cepat yang membuka Pos Parkir dengan query param `?filter=overnight`.

## Verification Evidence
- `npm run typecheck`: exit code 0 (0 `any` types)
- `npm run typecheck:functions`: exit code 0
- `npm run test:printer`: 8/8 tests passed
- `tests/parkingDuration.test.ts`: 4/4 tests passed
- `npm run build`: exit code 0 (`vite build` + PWA `generateSW`)
