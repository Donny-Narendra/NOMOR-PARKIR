---
phase: 16
verified: 2026-12-31T12:00:00Z
status: passed
score: 20/20 must-haves verified
is_re_verification: false
---

# Phase 16 Verification — Local Hardware Bridge & TCP 9100 Simulator (Dual Printer Mode: USB Thermal & LAN Thermal)

## Summary

Phase 16 was independently verified against `.gsd/ROADMAP.md` and all four execution plans (`16-1-PLAN.md` through `16-4-PLAN.md`) using fresh repository inspection, git history diffing, and live command execution on Windows PowerShell 5.1 (Node.js v24.21.0). All **20/20** must-have truths passed with empirical evidence, **0** blockers were found, and the main Cloudflare Pages application remains completely untouched and green.

## Must-Haves

### Truths

| # | Truth (Source) | Status | Empirical Evidence |
|---|----------------|--------|--------------------|
| 1 | `hardware-bridge/` is fully isolated with its own `package.json`, `hardware-bridge/node_modules/` in `.gitignore`, and zero edits to `src/`, `functions/`, `migrations/`, or root `package.json` (16-1, ROADMAP) | ✓ VERIFIED | `git diff 78fa016~1..HEAD -- src functions migrations package.json` returned empty output (exit 0). `git diff --name-status 78fa016~1..HEAD` listed only `.gitignore`, `.gsd/phases/16/*-SUMMARY.md`, and `hardware-bridge/*`. `.gitignore` line 6 contains `hardware-bridge/node_modules/`. |
| 2 | `hardware-bridge/` dependencies (`serialport`, `ws`) install and load on Windows without native C++ compile failures (16-1, ROADMAP) | ✓ VERIFIED | `hardware-bridge/package.json` declares `"serialport": "^13.0.0"` and `"ws": "^8.18.0"` (`"type": "commonjs"`). Live load via `node -e` printed `DEPS: function function function` for `SerialPort`, `ReadlineParser`, and `WebSocketServer`. |
| 3 | Root `npm run typecheck`, `npm run typecheck:functions`, and `npm run build` all pass with exit 0 (16-1, 16-4, ROADMAP) | ✓ VERIFIED | All three commands executed separately and exited `0` (`vite v6.4.6`, `dist/` built in `3.01s`, PWA precache `7 entries (1088.75 KiB)`). |
| 4 | `hardware-bridge/src/escpos.js` supports both `payload.rawEscPosBase64` passthrough and ticket-object generation including Init, Hero `0x1D 0x21 0x22`, QR Code 6 digit `0x1D 0x28 0x6B` (Model 2, module 6, EC-M), WIB timestamp, Feed `0x1B 0x64 0x04`, and Auto-Cutter `0x1D 0x56 0x42 0x00` (16-1) | ✓ VERIFIED | Live hex check output: `QR_HEX: 1d286b0400314132001d286b03003143061d286b03003145311d286b09003150303131393939391d286b0300315130`, `HERO_HEX: 1d2122`, `CUT_HEX: 1d564200`, `RAW_HEX: 1b4041` (from `'G0BB'`). Byte sequence matches `src/utils/escposBuilder.ts`. `npm test` Test 1 passed. |
| 5 | `hardware-bridge/config.json` contains all 14 required default fields (16-1) | ✓ VERIFIED | Verified exact JSON contents: `bridgePort: 3001`, `arduinoPort: "COM3"`, `arduinoBaudRate: 115200`, `autoDetectArduino: true`, `reconnectIntervalMs: 3000`, `printerMode: "usb"`, `usbPrinterName: ""`, `lanPrinterHost: "192.168.1.200"`, `lanPrinterPort: 9100`, `simulatorHost: "127.0.0.1"`, `simulatorPort: 9100`, `printerTimeoutMs: 3000`, `siteName: "PARKIR WISATA"`, `lostTicketFine: 0`. |
| 6 | `lanTransport.js` sends raw ESC/POS via `net.Socket` with `printerTimeoutMs`, translates `ECONNREFUSED`/`EHOSTUNREACH`/`ETIMEDOUT`/`ENOTFOUND`, and always calls `socket.destroy()` (16-2) | ✓ VERIFIED | Code inspected (`cleanup()` removes listeners and calls `socket.destroy()`). Live probe printed `TCP_REFUSED_ERR: ECONNREFUSED Koneksi ke printer TCP ditolak ...` and `TCP_TIMEOUT_ERR: ETIMEDOUT 204ms Printer TCP timeout setelah 200ms ...`. |
| 7 | `usbWindowsTransport.js` sends raw ESC/POS via `winspool.drv` (`RAW` datatype) PowerShell C# `RawPrinterHelper` without Zadig/node-gyp, passes inputs via `env`, cleans up temp `.bin` files, and rejects empty printer name or spooler failure (16-2) | ✓ VERIFIED | Live Windows PowerShell 5.1 probes: empty name rejected with `Nama Printer USB Windows belum dipilih (usbPrinterName kosong)...`; nonexistent printer `"__NONEXISTENT_NP_TEST_PRINTER__"` compiled C# cleanly, threw `OpenPrinter gagal untuk '__NONEXISTENT_NP_TEST_PRINTER__' (Win32 error 1801)`, and cleaned up temp file (`TEMP_BEFORE: 0 TEMP_AFTER: 0`). |
| 8 | `listWindowsPrinters()` returns installed Windows printers as structured JSON array (16-2) | ✓ VERIFIED | Live probe returned `PRINTERS_COUNT: 4` including `{"Name":"58mm Series Printer","PortName":"USB002","DriverName":"58","PrinterStatus":"Normal"}`, `Canon iP2700 series`, and `Microsoft Print to PDF`. |
| 9 | `printers/index.js` routes `usb`, `lan`, and `simulator` through the single ESC/POS source `src/escpos.js` (16-2, ROADMAP) | ✓ VERIFIED | `Select-String` across `hardware-bridge/src/` confirmed `0x1b`/`0x1d` generation exists solely in `escpos.js` (with `simulator.js` only parsing them). `printers/index.js` calls `buildTicketBuffer()` once before dispatching to `sendRawToWindowsPrinter` or `sendRawToTcp`. |
| 10 | `simulator.js` runs TCP `127.0.0.1:9100`, parses ASCII lines byte-by-byte, extracts 6-digit QR (`1D 28 6B ... 31 50 30`), detects Auto-Cutter (`1D 56`), and renders clean receipt preview (16-2) | ✓ VERIFIED | `npm test` Test 2 passed (`lanTransport.js` -> `simulator.js`). Live preview render output showed `Masuk: 31/12/26 12.30 WIB`, `DENDA KARCIS HILANG: Rp 15.000`, `[QR CODE 6 DIGIT]: 119999`, and `[AUTO-CUTTER]: TERDETEKSI (GS V)`. |
| 11 | `arduino.js` connects to `COM3 @ 115200` with auto-detect for VIDs `0403`, `1a86`, `10c4`, `2341` when default port is missing and `autoDetectArduino: true` (16-3) | ✓ VERIFIED | Live mock probe with `COM3` absent and `COM7` (`vendorId: '1A86'`) resolved `activePort: 'COM7'`, `baudRate: 115200`, matching `ARDUINO_KNOWN_VIDS`. |
| 12 | `arduino.js` is crash-resistant on serial error/disconnect, sets `connected: false`, and schedules reconnect every `reconnectIntervalMs` (16-3) | ✓ VERIFIED | Listeners (`error`, `close`, `open`) are attached before `port.open()`. Live probe emitted `error('USB unplugged')` and verified clean transition to `connected: false` without crashing. |
| 13 | `arduino.js` enforces 0-client safety for `ENTRY_PRESSED` (no gate event, warning + beep) and broadcasts when `>=1` WS client exists, aligned with `portal_parkir_controller.ino` (16-3) | ✓ VERIFIED | Live probe output `ARDUINO_FULL_OK { activePort: 'COM7', beeps: 1, entries: 1, statuses: 3, written: [ 'OPEN_ENTRY\n' ] }`. Verified firmware protocol in `firmware/portal_parkir_controller/portal_parkir_controller.ino` (115200 baud, `ENTRY_PRESSED`, `OPEN_ENTRY`, `OPEN_EXIT`, `PING`/`PONG`). |
| 14 | `arduino.js` `sendCommand()` writes command + `\n` and awaits `drain()` (16-3) | ✓ VERIFIED | Live probe verified `written: [ 'OPEN_ENTRY\n' ]` and `drained === true` before resolving. |
| 15 | `public/index.html` is a dark-theme, 100% offline bench test panel with zero external CDN dependencies and matching `bridge.js` API & WebSocket payload shapes (16-3) | ✓ VERIFIED | `Select-String` scan for `https?://|//cdn|<script src|<link href|@import|url(http` matched ONLY line 829 (`return 'http://127.0.0.1:3001';` fallback for `file://`). Verified field-by-field alignment (`wsClients`, `uptimeSeconds`, `arduino.*`, `printer.*`, `config.*`, `printers[].{Name,PortName,PrinterStatus}`, `STATUS`, `ENTRY_PRESSED`) and all 7 REST routes. |
| 16 | `bridge.js` binds strictly to `127.0.0.1:bridgePort` and applies CORS + `Access-Control-Allow-Private-Network: true` for allowed origins only (16-4) | ✓ VERIFIED | `Select-String` confirmed `BIND_HOST = '127.0.0.1'` and `server.listen(listenPort, BIND_HOST)` (zero `0.0.0.0`). `npm test` Test 4 passed allowed origins (`https://nomor-parkir.pages.dev`, `https://preview-abc.nomor-parkir.pages.dev`, `http://localhost:5173`, `http://127.0.0.1:3001`), `OPTIONS` 204 + PNA header, and blocked `https://evil.example.com`. |
| 17 | `POST /api/entry/print-and-open` enforces fail-safe print-before-open: HTTP `502` and `0` `OPEN_ENTRY` sent when printer/simulator fails (16-4) | ✓ VERIFIED | `npm test` Test 3 passed against a guaranteed-dead TCP port: status `502`, `ok: false`, `stage: 'printer'`, `gateOpened: false`, `mockArduino.sentCommands.length === 0`. |
| 18 | `POST /api/config/printer` validates inputs, persists atomically to `config.json`, and broadcasts updated `STATUS` over WebSocket (16-4) | ✓ VERIFIED | `npm test` Test 4 verified `400` on invalid mode & malformed JSON, `200` on valid `lan` switch (`192.168.1.210:9100`), persistence to isolated temp config file (real `config.json` unchanged), and WS `STATUS` broadcast. |
| 19 | All REST endpoints (`/`, `/api/status`, `/api/printers/usb`, `/api/config/printer`, `/api/entry/print-and-open`, `/api/printer/test`, `/api/gate/open-entry`, `/open-entry`, `/api/gate/open-exit`, `/open-exit`) and WS events (`STATUS`, `ENTRY_PRESSED`) work on the same server/port (16-4) | ✓ VERIFIED | `npm test` Tests 4 and 5 verified every endpoint, WS connection `STATUS`, `ENTRY_PRESSED` relay, `POST /api/printer/test` (no `OPEN_ENTRY`), `/open-entry` & `/open-exit` aliases, `GET /` HTML, and `404` unknown route. |
| 20 | `start-bridge.bat`, `start-simulator.bat`, `README.md`, and `test/bridge.test.js` are complete and `npm test` passes 100% (16-4) | ✓ VERIFIED | All 14 required files exist and are substantive. `README.md` covers install, USB selection (`winspool.drv`, zero Zadig/WinUSB mentions), Simulator + fail-safe test, LAN migration (`192.168.1.200:9100`), Auto-Start Windows (`shell:startup` & Task Scheduler), API table, and troubleshooting. `npm test` passed `5/5` (`0` failed, `0` skipped, `841.7755ms`). |

### Artifacts (14/14 Required Files)

| Path | Size (Bytes) | Exists | Substantive | Wired |
|------|--------------|--------|-------------|-------|
| `hardware-bridge/package.json` | 414 | ✓ | ✓ | ✓ |
| `hardware-bridge/config.json` | 389 | ✓ | ✓ | ✓ |
| `hardware-bridge/src/escpos.js` | 8312 | ✓ | ✓ | ✓ |
| `hardware-bridge/src/arduino.js` | 16422 | ✓ | ✓ | ✓ |
| `hardware-bridge/src/printers/index.js` | 3638 | ✓ | ✓ | ✓ |
| `hardware-bridge/src/printers/lanTransport.js` | 4859 | ✓ | ✓ | ✓ |
| `hardware-bridge/src/printers/usbWindowsTransport.js` | 10481 | ✓ | ✓ | ✓ |
| `hardware-bridge/src/bridge.js` | 21488 | ✓ | ✓ | ✓ |
| `hardware-bridge/src/simulator.js` | 9872 | ✓ | ✓ | ✓ |
| `hardware-bridge/public/index.html` | 45897 | ✓ | ✓ | ✓ |
| `hardware-bridge/start-bridge.bat` | 730 | ✓ | ✓ | ✓ |
| `hardware-bridge/start-simulator.bat` | 470 | ✓ | ✓ | ✓ |
| `hardware-bridge/README.md` | 9636 | ✓ | ✓ | ✓ |
| `hardware-bridge/test/bridge.test.js` | 16269 | ✓ | ✓ | ✓ |

*(Note: `hardware-bridge/package-lock.json` (11700 bytes) and ignored `hardware-bridge/node_modules/` are also present.)*

### Key Links

| From | To | Via | Status |
|------|----|-----|--------|
| `hardware-bridge/src/printers/index.js` | `hardware-bridge/src/escpos.js` | `require('../escpos').buildTicketBuffer` | ✓ WIRED |
| `hardware-bridge/src/printers/index.js` | `lanTransport.js` (`lan` & `simulator`) | `sendRawToTcp` | ✓ WIRED |
| `hardware-bridge/src/printers/index.js` | `usbWindowsTransport.js` (`usb`) | `sendRawToWindowsPrinter` & `listWindowsPrinters` | ✓ WIRED |
| `hardware-bridge/src/bridge.js` | `src/printers/index.js`, `src/arduino.js`, `config.json`, `public/index.html` | `createBridgeServer` HTTP/WS handlers | ✓ WIRED |
| `hardware-bridge/public/index.html` | `src/bridge.js` | `fetch` (7 REST endpoints) + `WebSocket` (`STATUS`, `ENTRY_PRESSED`) | ✓ WIRED |
| `hardware-bridge/src/arduino.js` | `firmware/portal_parkir_controller/portal_parkir_controller.ino` | 115200 baud newline ASCII (`ENTRY_PRESSED`, `OPEN_ENTRY`, `OPEN_EXIT`, `PONG`) | ✓ WIRED |
| `hardware-bridge/test/bridge.test.js` | `escpos.js`, `lanTransport.js`, `simulator.js`, `bridge.js` | `node --test` (5/5 passing) | ✓ WIRED |

## Live Command Evidence

### 1. Git Isolation Verification
- `git diff --name-status 78fa016~1..HEAD` -> exit `0` (only `.gitignore`, `.gsd/phases/16/*-SUMMARY.md`, and `hardware-bridge/*`).
- `git diff 78fa016~1..HEAD -- src functions migrations package.json` -> exit `0` (no output / zero changes).
- `git diff 78fa016~1..HEAD -- .gitignore` -> exit `0`, single line added: `+hardware-bridge/node_modules/`.

### 2. Root Build & Typecheck Verification
- `npm run typecheck` -> exit `0` (`tsc --noEmit`).
- `npm run typecheck:functions` -> exit `0` (`tsc --noEmit -p tsconfig.functions.json`).
- `npm run build` -> exit `0` (`vite v6.4.6`, `1674 modules transformed`, `✓ built in 3.01s`, `PWA v2.0.0`, `precache 7 entries (1088.75 KiB)`).

### 3. `hardware-bridge/` Automated Tests (`npm test`)
```
✔ Test 1 — ESC/POS Builder menghasilkan Init, Hero 3x3, QR 6 digit, Feed, Auto-Cutter, teks wajib, dan passthrough rawEscPosBase64 (1.6669ms)
✔ Test 2 — Integrasi lanTransport.js -> simulator.js mengekstrak QR 6 digit, teks, dan Auto-Cutter (18.4669ms)
✔ Test 3 — Fail-Safe Cetak-Baru-Buka: simulator mati mengembalikan HTTP 502 dan TIDAK mengirim OPEN_ENTRY (44.7537ms)
✔ Test 4 — Sukses cetak-baru-buka, test print, alias gate, persistensi config, WS events, dan CORS/PNA (31.1512ms)
✔ Test 5 — Endpoint GET /api/status, GET /api/printers/usb, dan GET / Panel Uji Meja (624.4217ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 841.7755
```

### 4. Additional Empirical Probes
- Windows Spooler listing (`listWindowsPrinters()`): `PRINTERS_COUNT: 4` (detected `58mm Series Printer` on `USB002`).
- Windows C# `RawPrinterHelper` compile + Win32 error + temp cleanup (`sendRawToWindowsPrinter` with nonexistent printer): `TEMP_BEFORE: 0 TEMP_AFTER: 0`, threw `OpenPrinter gagal ... (Win32 error 1801)`.
- `ArduinoManager` mock serial test (auto-detect `1A86` -> `COM7`, 0-client beep/no-emit, 1-client emit, `sendCommand('OPEN_ENTRY')` -> `'OPEN_ENTRY\n'` + `drain()`, error event disconnect anti-crash): `ARDUINO_FULL_OK`.
- `lanTransport.js` error probe: `ECONNREFUSED` and `ETIMEDOUT` both raised with Indonesian diagnostics and destroyed socket.
- `escpos.js` + `simulator.js` byte/preview check: exact QR Code `GS ( k` bytes (`1d286b...`), Hero `1d2122`, Auto-Cutter `1d564200`, WIB formatting `31/12/26 12.30 WIB`.

## Anti-Patterns & Notes

- **Blockers (🛑):** None.
- **Warnings (⚠️):** None.
- **Info (ℹ️):**
  1. In `hardware-bridge/src/printers/lanTransport.js`, `finishGraceTimer` uses `Math.min(250, effectiveTimeoutMs)`, so if a caller sets `timeoutMs <= 250` against a server that never sends TCP FIN, the `timeout` handler races with `finishGraceTimer` (~204ms). With the default `printerTimeoutMs = 3000` this is not an issue (250ms finishes cleanly on half-open LAN printers, while dead peers time out at 3000ms).
  2. `.gsd/ROADMAP.md` still shows `Phase 16` as `⬜ Planned`; orchestrator should update status to Verified after reviewing this report.

## Human Verification Recommended (Physical Bench Check)

These physical hardware steps cannot be exercised headlessly and are recommended before field rollout:
1. **Physical USB Print Test:** Launch `hardware-bridge/start-bridge.bat`, open `http://127.0.0.1:3001`, select `58mm Series Printer` (`USB002`), click **Simpan Mode Printer**, and click **Tes Cetak Karcis (QR 6 Digit)** to verify paper feed, scannable QR code `#119999`, and auto-cutter/tear-off.
2. **Physical Arduino Nano Serial & Relay Test:** Plug in Arduino Nano (`COM3` @ `115200`), verify badge turns green, press physical arcade button with 0 WS tabs (expect audible beep & no relay trigger), then with Panel Uji Meja open (expect ticket print + CH1 relay pulse 800ms).
3. **Browser PNA Check from Production Origin:** Open `https://nomor-parkir.pages.dev` in Chrome/Edge on the booth PC and verify Private Network Access requests to `http://127.0.0.1:3001` succeed without mixed-content or PNA prompts blocking traffic.

## Verdict

**PASS** — 20/20 must-haves verified with direct codebase inspection and live empirical command outputs. No gap closure plans required.
