---
phase: 14
plan: 14-3
completed_at: 2026-12-10T15:52:49+07:00
---

# Summary: Plan 14.3 — Cetak Karcis Hybrid + QR Code 6 Digit (ESC/POS, RawBT, & Browser Print)

## Results
- 3 tasks completed (`b56487d`, `dc16122`, `830f4cb`)
- Zero `any` types across all added and modified files
- `npm run test:printer` (13/13 pass), `npm run typecheck`, `npm run typecheck:functions`, and `npm run build` all passed (exit code 0)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Install library QR lokal dan buat helper offline `src/utils/qrCodeSvg.ts` | `b56487d` | ✅ |
| 2 | Tambahkan ESC/POS QR Code native (`GS ( k`) dan format Hybrid di `escposBuilder.ts` | `dc16122` | ✅ |
| 3 | Perbarui Browser Print HTML di `printer.ts` dan tambahkan unit test di `tests/escposRawbt.test.ts` | `830f4cb` | ✅ |

## Deviations Applied
- `[Rule 3 - Blocking]` Added minimal `?? '-'` null-safety guards in `src/lib/printer.ts` during Task 2 so `npm run typecheck` passed after `EscPosTicketPayload` made `plateNumber` and `vehicleName` optional/nullable (before Task 3 replaced that block with full hybrid HTML + offline SVG QR rendering).
- `[Rule 3 - Blocking]` Added a `node:module` `createRequire` banner in `scripts/run-printer-tests.mjs` (`esbuild` Node ESM bundle) because `qrcode`'s Node entry (`lib/server.js` -> `lib/renderer/png.js`) executes `require('fs')`, which threw `Dynamic require of "fs" is not supported` under `format: 'esm'` in Node 24.

## Files Changed
- `package.json`, `package-lock.json` — Installed local offline `qrcode` (`^1.5.4`) and `@types/qrcode` (`^1.5.x`) packages.
- `src/utils/qrCodeSvg.ts` — Created synchronous offline `buildQrCodeSvgString()` (Error Correction `M`, `quietZone = 2`, single `<path fill="#000000">` over white `<rect>`) and `formatEntryDateTimeWib2DigitYear()` (`DD/MM/YY HH.mm WIB` in `Asia/Jakarta`).
- `src/utils/escposBuilder.ts` — Extended `EscPosTicketPayload` (`plateNumber?`, `vehicleName?`, `entrySource?`, `isGeneralDispenser?`, `lostTicketFine?`), added `buildEscPosQrCodeBytes()` emitting native ESC/POS `GS ( k` (`0x1D, 0x28, 0x6B`, Model 2, module size `5` for `58mm` / `6` for `80mm`, Error Correction `M`) centered right below the 6-digit Hero Block, and implemented hybrid formatting for `STAFF`, `DISPENSER` Opsi A, and `DISPENSER` Opsi B plus bold STNK warning and conditional lost-ticket fine.
- `src/lib/thermalEscPos.ts` — Re-exported updated `EscPosTicketPayload`, `EscPosBuilderOptions`, `ReceiptType`, and `buildEscPosQrCodeBytes`.
- `src/lib/printer.ts` — Updated `buildBrowserPrintReceiptHtml()` to embed offline inline SVG QR Code (`104px` for `58mm`, `124px` for `80mm`) below `.ticket-number` inside `.hero`, plus hybrid `STAFF` vs `DISPENSER` Opsi A/B layout and bold STNK warning / optional fine footer.
- `scripts/run-printer-tests.mjs` — Added `createRequire` banner for Node ESM execution of bundled CJS packages (`qrcode`).
- `tests/escposRawbt.test.ts` — Preserved all 8 Phase 6 & Phase 11 assertions and added 5 new tests verifying native ESC/POS `GS ( k` bytes (`58mm` & `80mm`), `DISPENSER` Opsi A & Opsi B ESC/POS output, offline `buildQrCodeSvgString()` & `formatEntryDateTimeWib2DigitYear()`, and `buildBrowserPrintReceiptHtml()` offline SVG QR & hybrid layouts without external HTTP/HTTPS URLs.

## Verification
- `npm run test:printer`: ✅ 13/13 tests passed (0 failed, 0 skipped)
- `npm run typecheck`: ✅ Passed (exit code 0)
- `npm run typecheck:functions`: ✅ Passed (exit code 0)
- `npm run build`: ✅ Passed (`tsc --noEmit && vite build`, exit code 0)
- `Select-String` `\bany\b` across `src/utils/qrCodeSvg.ts`, `src/utils/escposBuilder.ts`, `src/lib/thermalEscPos.ts`, `src/lib/printer.ts`, `tests/escposRawbt.test.ts`: ✅ 0 matches

## Deferred
- None within Plan 14.3 scope.
