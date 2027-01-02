---
phase: 17
plan: 4
completed_at: 2027-01-02T21:10:00+07:00
duration_minutes: 5
---

# Summary: Plan 17.4 — Tab Pengaturan Printer (Bridge & Barcode), Mode Dispenser & Perangkat (Mode 3 + Diagnostik), & Indikator Header Real-Time

## Results
- 3/3 tasks completed and committed atomically
- All verifications passed (`npm run typecheck`, `npm run build`, `npm run test:printer` 20/20)
- Zero `any`, zero `setInterval` HTTP polling, zero stale `local_bridge` references across modified files
- 3 Rule 3 blocking TypeScript fixes applied so project-wide `npm run typecheck` and `npm run build` succeed

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Upgrade `PrinterConfigTab.tsx` dengan metode ke-5 `HARDWARE_BRIDGE`, input URL Bridge, pilihan `barcodeMode` (`qr`/`code128`/`both`), status live WebSocket/Arduino/Printer, tombol Tes Koneksi & Cetak via Bridge, dan preview struk QR/Code 128 SVG | `5461a18` | ✅ |
| 2 | Upgrade `DispenserConfigTab.tsx` dengan opsi ke-3 `AUTO_GATE_BRIDGE` (grid `lg:grid-cols-3`), sinkronisasi URL Bridge + checkbox `autoUseBridgePrinter`, 3 toggle `role="switch"`, cooldown `1–15` detik (default `3`), dan Panel Diagnostik Cepat (CH1/CH2/Tes Cetak) | `cfb07ad` | ✅ |
| 3 | Tambahkan badge status real-time Bridge/Hardware (Hijau/Kuning/Merah, responsif 390px/768px/1440px, klikable ke Pengaturan) di `AppShell.tsx` & teruskan `onOpenPrinterTab` di `SettingsPage.tsx` | `b22d92e` | ✅ |

## Deviations Applied
3 pre-existing TypeScript compilation errors from Plans 17.1–17.3 blocked `npm run typecheck` and `npm run build` (`tsc --noEmit && vite build`). Fixed minimally as Rule 3 blocking issues in commit `5461a18`:
- `[Rule 3 - Blocking]` `src/hooks/useOfflineSync.ts`: menambahkan entri `GATE_OVERRIDE: 4` pada `OP_PRIORITY: Record<SyncOperationType, number>`.
- `[Rule 3 - Blocking]` `src/pages/DispenserKioskPage.tsx`: memperbarui perbandingan lama `printerCfg.mode === 'local_bridge'` menjadi `printerCfg.mode === 'HARDWARE_BRIDGE'`.
- `[Rule 3 - Blocking]` `src/utils/exportAuditExceptionsXlsx.ts`: menambahkan `case 'GATE_OVERRIDE': return 'BUKA PORTAL MANUAL';` pada `formatActionTypeLabel`.

## Files Changed
- `src/components/settings/PrinterConfigTab.tsx` — Memindahkan metode ke-5 ke `HARDWARE_BRIDGE` (tetap menjaga 4 metode lama `webusb`, `bluetooth`, `browser_kiosk`, `RAWBT` utuh), menambahkan input URL Bridge (read-only pada Desktop App) dengan validasi URL, radio `barcodeMode` (`qr`/`code128`/`both`), panel status live via `subscribeBridgeStatus` + tombol manual `Refresh Status`, tombol `Tes Koneksi & Cetak Karcis via Bridge`, dan preview struk SVG QR / Code 128 / Keduanya.
- `src/components/settings/DispenserConfigTab.tsx` — Menambahkan prop opsional `onOpenPrinterTab`, mengubah grid mode operasional menjadi `grid-cols-1 lg:grid-cols-3` dengan kartu ke-3 `AUTO_GATE_BRIDGE`, panel sinkronisasi URL Bridge + checkbox `autoUseBridgePrinter` (otomatis mengarahkan printer lokal ke `HARDWARE_BRIDGE` saat disimpan), 3 tombol switch `role="switch"` (`min-h-[44px]`), input cooldown `1–15` detik (`clampAutoGateCooldownSeconds`), serta Panel Diagnostik Cepat (status live + `Refresh Status` + `Tes Buka Portal Masuk (CH1)`, `Tes Buka Portal Keluar (CH2)`, `Tes Cetak Karcis`). Seluruh pengaturan Mode 1 (`STAFF`) dan Mode 2 (`DISPENSER`) serta Denda Karcis Hilang global tetap utuh.
- `src/components/layout/AppShell.tsx` — Menambahkan prop opsional `onOpenHardwareSettings`, berlangganan `PRINTER_CONFIG_CHANGED_EVENT`, `DISPENSER_CONFIG_CHANGED_EVENT`, dan `subscribeBridgeStatus` (tanpa polling HTTP), mengganti badge statis menjadi tombol real-time Hijau (`Bridge Siap • [USB/LAN/SIM] • Arduino OK`), Kuning (`Bridge Terhubung • Arduino Terputus`), Merah (`Hardware Bridge Terputus`) dengan label kompak pada `sm:`/`md:` dan ikon+titik status pada `< sm` (`390px`) agar bebas horizontal overflow, serta menampilkan label printer aktif saat mode Bridge nonaktif.
- `src/pages/SettingsPage.tsx` — Meneruskan `onOpenPrinterTab={() => setActiveTab('printer')}` ke `<DispenserConfigTab />`.
- `src/hooks/useOfflineSync.ts` — `[Rule 3]` Menambahkan `GATE_OVERRIDE: 4` di `OP_PRIORITY`.
- `src/pages/DispenserKioskPage.tsx` — `[Rule 3]` Memperbarui `'local_bridge'` -> `'HARDWARE_BRIDGE'`.
- `src/utils/exportAuditExceptionsXlsx.ts` — `[Rule 3]` Menambahkan `case 'GATE_OVERRIDE'` pada `formatActionTypeLabel`.

## Verification
- `npm run typecheck`: ✅ Passed (exit code 0, `tsc --noEmit` 0 errors)
- `npm run build`: ✅ Passed (exit code 0, `✓ built in 4.03s`, PWA v2.0.0 generated `dist/sw.js` & `dist/workbox-abeb32eb.js`)
- `npm run test:printer`: ✅ Passed (20/20 tests pass, 0 fail, `duration_ms 120.6422`)
- Audit `Select-String` (`\bany\b|setInterval|local_bridge`) pada 4 file utama: ✅ Bersih (hanya 1 komentar lama `tanpa setInterval API polling` di `DispenserConfigTab.tsx`)

## Deferred / Out of Scope
- Integrasi `onOpenHardwareSettings` dari `src/App.tsx` (beserta listener `ENTRY_PRESSED` latar belakang & auto-open CH2 di workspace kasir) akan dikerjakan pada **Plan 17.5**.
- Verifikasi visual browser / screenshot responsif `390px`/`768px`/`1440px` serta uji end-to-end dengan Bridge/Arduino fisik atau simulator dijadwalkan pada **`/verify 17`**.
- Note: `.gsd/STATE.md` tidak diubah di plan ini karena berada di luar `files_modified` Plan 17.4.
