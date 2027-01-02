---
phase: 17
plan: 3
completed_at: 2027-01-02T14:15:00Z
duration_minutes: 10
---

# Summary: Plan 17.3 — Service `hardwareBridgeClient.ts`, Cetak ESC/POS Barcode 1D/QR & Utilitas Konfigurasi Mode 3

## Results
- 3/3 tasks completed and committed atomically
- Zero `any` types and zero `setInterval` HTTP polling in all modified/added source files
- Zero errors in all 9 Plan 17.3 files under `npm run typecheck`
- `npm run test:printer` (20/20) and `tests/dispenserConfig.test.ts` (7/7) passed

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Buat service global `src/services/hardwareBridgeClient.ts` & jadikan `src/lib/hardwareBridge.ts` thin re-export | `3786d8e` | ✅ |
| 2 | Perbarui ESC/POS Code 128 di `escposBuilder.ts`, `thermalEscPos.ts`, & routing printer `HARDWARE_BRIDGE` di `printer.ts` | `112bd11` | ✅ |
| 3 | Perluas `dispenserConfig.ts` (Mode 3), tambah `peekNextDailyTicketNumber` di `devicePrefix.ts`, & perbarui unit tests | `661a33f` | ✅ |

## Deviations Applied
- [Rule 1 - Test Alignment] Pada Task 2, dua assertion `'local_bridge'` di `tests/escposRawbt.test.ts` (`Desktop App auto-redirects legacy saved webusb config to HARDWARE_BRIDGE and normalizes on save`) langsung diselaraskan ke `'HARDWARE_BRIDGE'` agar `<verify>` `npm run test:printer` pada Task 2 lulus sebelum commit Task 2. Pengujian baru (`barcodeMode: 'code128'`, `'both'`, normalisasi baca legacy `'local_bridge'`, `shouldAutoConnectBridge()`) tetap ditambahkan pada Task 3 sesuai rencana.

## Files Changed
- `src/services/hardwareBridgeClient.ts` (new) — Singleton klien WebSocket & REST Local Hardware Bridge: `DEFAULT_BRIDGE_URL`, `getHardwareBridgeBaseUrl()`, `setHardwareBridgeBaseUrl()` (validasi `http://`/`https://` + `reconnectBridge()` bila aktif), `getHardwareBridgeWsUrl()`, `shouldAutoConnectBridge()` (`isDesktopApp()`, `HARDWARE_BRIDGE`, legacy `'local_bridge'`, `AUTO_GATE_BRIDGE`), auto-reconnect fixed **3000 ms** (`RECONNECT_INTERVAL_MS = 3000`), deduplikasi `ENTRY_PRESSED` (`300 ms`), recovery `focus`/`online`/`visibilitychange`, `BridgeLiveSummary` + `getBridgeLiveSummary()`, `fetchWithTimeout` (`AbortController`: `PRINT_TIMEOUT_MS = 6000`, `GATE_TIMEOUT_MS = 4000`), 5 fungsi async utama (`printAndOpenEntry`, `printTicketOnly`, `openEntryGate`, `openExitGate`, `testBridgePrint`) dengan penanganan HTTP `502`/`503`/`AbortError`, serta seluruh wrapper kompatibilitas lama.
- `src/lib/hardwareBridge.ts` — Thin re-export: `export * from '../services/hardwareBridgeClient';`.
- `src/utils/escposBuilder.ts` — Tambah `ESC_POS_CODE128_HEIGHT`, `ESC_POS_CODE128_WIDTH`, `ESC_POS_CODE128_HRI_NONE`, `buildEscPosCode128Bytes(data)` (`GS k 73` Set B `{B`), dan opsi `barcodeMode?: TicketBarcodeMode` (default `'qr'`) untuk mendukung `'qr'`, `'code128'`, dan `'both'` pada Hero Block.
- `src/lib/thermalEscPos.ts` — Ekspor ulang `buildEscPosCode128Bytes` dan teruskan `barcodeMode: config.barcodeMode ?? 'qr'` ke `buildEscPosTicket`.
- `src/lib/printer.ts` — Ekspor `PRINTER_CONFIG_CHANGED_EVENT` dan dispatch `CustomEvent` saat `savePrinterConfig()`, tambah default `bridgeUrl` & `barcodeMode: 'qr'`, normalisasi baca legacy `'local_bridge'` -> `'HARDWARE_BRIDGE'` di `loadPrinterConfig()`, simpan `bridgeUrl` via `setHardwareBridgeBaseUrl()` (kecuali Desktop App), dan rutekan `connectPrinterDevice` & `printParkingTicket` mode `HARDWARE_BRIDGE` ke `printTicketOnly()` sambil menjaga `webusb`, `bluetooth`, `browser_kiosk`, dan `RAWBT` tetap utuh.
- `src/utils/dispenserConfig.ts` — Tambah `MIN_AUTO_GATE_COOLDOWN_SECONDS = 1`, `MAX_AUTO_GATE_COOLDOWN_SECONDS = 15`, `DEFAULT_AUTO_GATE_COOLDOWN_SECONDS = 3`, `clampAutoGateCooldownSeconds()`, dukungan `DeviceOperationalMode` `'AUTO_GATE_BRIDGE'`, dan 5 field Mode 3 (`autoUseBridgePrinter`, `autoPrintAndOpenEntry`, `autoOpenExitGate`, `backgroundEntryNotify`, `autoGateCooldownSeconds`) tanpa mengubah `DEFAULT_COOLDOWN_SECONDS = 4`.
- `src/utils/devicePrefix.ts` — Tambah `peekNextDailyTicketNumber(now)` tanpa menulis ke `DAILY_SEQ_STORAGE_KEY`.
- `tests/escposRawbt.test.ts` — Update test Desktop App ke `'HARDWARE_BRIDGE'`, tambah uji `barcodeMode: 'code128'` & `'both'`, dan tambah uji normalisasi legacy `'local_bridge'` serta `shouldAutoConnectBridge()`.
- `tests/dispenserConfig.test.ts` — Perluas assertion `DEFAULT_DISPENSER_CONFIG` & `saveDispenserConfig`, tambah uji `AUTO_GATE_BRIDGE` + clamping `autoGateCooldownSeconds` (1–15, default 3), serta uji `peekNextDailyTicketNumber`.

## Verification
- `npx tsc --noEmit --skipLibCheck --target ES2020 --module ESNext --moduleResolution bundler --strict src/services/hardwareBridgeClient.ts src/lib/hardwareBridge.ts`: ✅ exit 0
- `npm run test:printer`: ✅ 20/20 passed (`duration_ms 115.6485`)
- `tests/dispenserConfig.test.ts` (bundled via `esbuild` + `node --test`): ✅ 7/7 passed (`duration_ms 59.4504`)
- Static check (`:\s*any\b|\bas\s+any\b|<any>|setInterval`) on all 7 source files: ✅ 0 matches
- `npm run typecheck`: ⚠️ exit 1 solely due to 4 pre-existing baseline files outside Plan 17.3 scope (0 errors in all 9 Plan 17.3 files; all 10 errors previously in `src/lib/printer.ts` and `src/utils/dispenserConfig.ts` are resolved)

## Deferred (Out-of-Scope Pre-Existing Baseline Errors from Plan 17.2)
Error `tsc --noEmit` berikut sudah ada sebelum Task 1 Plan 17.3 dieksekusi dan berada di luar `files_modified` Plan 17.3:
- `src/components/settings/PrinterConfigTab.tsx` (lines 147, 163, 170, 320, 329, 330): masih menggunakan literal `'local_bridge'` alih-alih `'HARDWARE_BRIDGE'`.
- `src/pages/DispenserKioskPage.tsx` (line 509): masih membandingkan `printerCfg.mode === 'local_bridge'`.
- `src/hooks/useOfflineSync.ts` (line 48): properti `'GATE_OVERRIDE'` belum ada pada `Record<SyncOperationType, number>`.
- `src/utils/exportAuditExceptionsXlsx.ts` (line 8): fungsi belum menangani nilai return untuk `'GATE_OVERRIDE'`.
