---
phase: 16
plan: 4
completed_at: 2026-12-31T12:00:00Z
duration_minutes: 8
---

# Summary: Plan 16.4 — HTTP + WebSocket Bridge Server, Skrip Windows/README & Verifikasi Uji Otomatis

## Results
- 3/3 tasks completed
- All verifications passed (`npm test` 5/5 in `hardware-bridge/`, root `npm run typecheck`, root `npm run build`)
- Full isolation maintained inside `hardware-bridge/` (zero modifications to `src/`, `functions/`, `migrations/`, root `package.json`, or `hardware-bridge/config.json`)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Implementasikan HTTP + WebSocket Bridge Server dengan CORS/PNA & Fail-Safe (`hardware-bridge/src/bridge.js`) | `d15c36f` | ✅ |
| 2 | Buat skrip Windows (`start-bridge.bat`, `start-simulator.bat`) dan panduan lengkap (`README.md`) | `e1e92fa` | ✅ |
| 3 | Bangun suite uji otomatis (`hardware-bridge/test/bridge.test.js`) dan verifikasi isolasi build root | `f516b54` | ✅ |

## Contract Alignment Notes
- `buildStatusPayload()` in `hardware-bridge/src/bridge.js` exposes `wsClients` and `uptimeSeconds` both at the top level (expected by `hardware-bridge/public/index.html`'s `applyStatus`) and inside `bridge: { host, port, uptimeSeconds, wsClients }` (specified in Plan 16.4).
- `POST /api/printer/test` returns `{ ok: true, ticket_number, printResult }` so `public/index.html` logs the printed ticket number without triggering Arduino relays.
- `ArduinoManager` integration binds `'status'` -> WS `STATUS` broadcast and `'entry_pressed'` -> WS `ENTRY_PRESSED` broadcast, and safely guards mock event emitters/lifecycle methods.
- `WebSocketServer` includes a `verifyClient` guard matching `isAllowedOrigin(origin)` while allowing non-browser local clients (no `Origin` header) and `file://` (`'null'`).

## Deviations Applied
- [Rule 2 - Missing Critical] Exposed `wsClients` and `uptimeSeconds` at top level of `GET /api/status` and WS `STATUS.data` in addition to `bridge.*` so `public/index.html` displays live WebSocket client count and uptime instead of `0` / `00:00:00`.
- [Rule 2 - Missing Critical] Added `verifyClient` origin check on `WebSocketServer` matching `isAllowedOrigin` to prevent cross-site WebSocket hijacking from unauthorized web origins while permitting local CLI/test clients and `file://`.
- [Rule 2 - Missing Critical] Included `ticket_number` in `POST /api/printer/test` response to match `public/index.html` logging expectation, and added Node.js presence guard + `call npm` invocation in `start-bridge.bat` / `start-simulator.bat`.

## Files Changed
- `hardware-bridge/src/bridge.js` - Local HTTP + WebSocket bridge server bound strictly to `127.0.0.1`, CORS/PNA enforcement, atomic `config.json` persistence, fail-safe HTTP `502` on `/api/entry/print-and-open`, test print, gate open/alias routes, and clean shutdown.
- `hardware-bridge/start-bridge.bat` - Windows double-click launcher with `chcp 65001`, Node.js check, automatic `npm install` when `node_modules` is absent, and `pause` on exit.
- `hardware-bridge/start-simulator.bat` - Windows double-click launcher for TCP 9100 thermal printer simulator with Node.js check and `pause` on exit.
- `hardware-bridge/README.md` - Operational guide in Indonesian covering initial setup, Windows Raw Spooler (`winspool.drv`) USB printer selection (without changing drivers), Simulator & fail-safe testing, USB-to-LAN migration (`192.168.1.200:9100`), Auto-Start (`shell:startup` & Task Scheduler), REST/WS endpoint reference, and troubleshooting.
- `hardware-bridge/test/bridge.test.js` - 5 automated tests using `node:test` and `node:assert/strict` with isolated temp `config.json` and mock Arduino.

## Verification
- `node -e "const { isAllowedOrigin } = require('./hardware-bridge/src/bridge'); ..."` : ✅ `BRIDGE_CORS_OK` (exit 0)
- `Test-Path` & `Select-String` checks on `start-bridge.bat`, `start-simulator.bat`, `README.md` : ✅ `True` × 4 (exit 0)
- `Push-Location hardware-bridge; npm test` : ✅ 5/5 pass, 0 fail (682.107 ms, exit 0)
  - Test 1 — ESC/POS Builder (Init, Hero 3x3, QR 6 digit, Feed, Auto-Cutter, mandatory text, `rawEscPosBase64` passthrough)
  - Test 2 — `lanTransport.js` -> `simulator.js` TCP integration (`primaryQrCode: '120042'`, `hasAutoCutter: true`, `PARKIR WISATA`)
  - Test 3 — Fail-Safe Cetak-Baru-Buka (dead simulator port -> HTTP `502`, `gateOpened: false`, `sentCommands.length === 0`)
  - Test 4 — Success print-and-open (`200`, `OPEN_ENTRY`), test print (`119999`, no gate trigger), `/open-entry` & `/open-exit` aliases, config validation (`400`) & persistence (`lan` `192.168.1.210:9100`), WS `STATUS`/`ENTRY_PRESSED` events, CORS & `Access-Control-Allow-Private-Network: true`, `config.json` untouched
  - Test 5 — `GET /api/status`, `GET /api/printers/usb` (real Windows `Get-Printer`), `GET /` HTML (`Panel Uji Meja`), `404` unknown route
- `npm run typecheck` (root) : ✅ Passed (exit 0)
- `npm run build` (root) : ✅ Passed — built in 2.86s, PWA precache 7 entries (exit 0)

## Deferred
None.
