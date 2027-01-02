---
phase: 17
plan: 1
completed_at: 2027-01-02T14:02:00Z
duration_minutes: 4
---

# Summary: Dukungan Barcode 1D (Code 128), Kompatibilitas Payload & Uji Print-Only/CORS di `hardware-bridge/`

## Results
- 2 tasks completed
- All verifications passed (`hardware-bridge/` `npm test`: 8/8 pass, exit code 0)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Tambah ESC/POS Code 128 (`GS k 73`), `barcodeMode`, kompatibilitas camelCase/snake_case & reprint di `escpos.js` + parser di `simulator.js` | `2e113ec` | ✅ |
| 2 | Normalisasi payload `POST /api/printer/test` & tambah uji otomatis Code 128, `both`, print-only (`200`/`502`), serta CORS/PNA di `bridge.test.js` | `b82a487` | ✅ |

## Deviations Applied
- [Rule 2 - Missing Critical] Clamped `payloadBytes` in `buildCode128Buffer` to 253 bytes so `payloadBytes.length + 2` cannot overflow the single-byte length parameter `n` in `GS k 73 n`.

## Files Changed
- `hardware-bridge/src/escpos.js` - Added `normalizeBarcodeMode`, `buildCode128Buffer` (`GS h 80`, `GS w 2`, `GS H 0`, `GS k 73` Code Set B), camelCase/snake_case payload compatibility, `isReprint`/`reprintTime` lines, optional `footerMessage`, and exported the new helpers while preserving `rawEscPosBase64` passthrough and default `barcodeMode = 'qr'`.
- `hardware-bridge/src/simulator.js` - Added `0x48`, `0x68`, and `0x77` to `GS_THREE_BYTE_CMDS`, parsed `GS k 73 n` (stripping `{A`/`{B`/`{C` Code Set prefix) into `barcodes` and `primaryBarcode`, and rendered `[BARCODE CODE128]` in `formatReceiptPreview` when present.
- `hardware-bridge/src/bridge.js` - Normalized optional camelCase and snake_case overrides (`ticketNumber`/`ticket_number`, `siteName`/`site_name`, `footerMessage`/`footer_message`, `barcodeMode`/`barcode_mode`, `vehicleName`/`vehicle_name`, `rateText`/`rate_text`, `lostTicketFine`/`lost_ticket_fine`) in `POST /api/printer/test` so both printed output and JSON response reflect caller overrides without triggering Arduino.
- `hardware-bridge/test/bridge.test.js` - Added Test 7 (`normalizeBarcodeMode`, default QR, Code 128 bytes & parser, `both`, `rawEscPosBase64` passthrough with `barcodeMode`) and Test 8 (`POST /api/printer/print` camelCase + `both` + `isReprint`, `POST /api/printer/test` with `barcodeMode`, `502` when simulator is down, and `OPTIONS`/`POST` CORS + `Access-Control-Allow-Private-Network: true` for `https://nomor-parkir.pages.dev` and `http://localhost:5173`).

## Verification
- Task 1 `node -e` check (`buildTicketBuffer` + `parseEscPosBuffer` for `code128` & `both`): ✅ Passed (`CODE128_SIM_OK`, exit code 0)
- Task 2 `Push-Location hardware-bridge; npm test; ...`: ✅ Passed (`tests 8`, `pass 8`, `fail 0`, `duration_ms 771.5053`)
- `hardware-bridge/config.json` unchanged: ✅ Confirmed in Test 4 & Test 8 assertions
- `rawEscPosBase64` passthrough & default `barcodeMode = 'qr'` intact: ✅ Confirmed in Test 1 & Test 7

## Deferred
None — executed strictly within Plan 17.1 scope.
