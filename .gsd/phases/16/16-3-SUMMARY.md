---
phase: 16
plan: 3
completed_at: 2026-12-31T18:51:57+07:00
duration_minutes: 3
---

# Summary: Plan 16.3 — Arduino Serial Manager (`src/arduino.js`) & Panel Uji Meja Offline (`public/index.html`)

## Results
- 2/2 tasks completed and committed atomically on isolated worktree branch.
- All task verifications, extra DI lifecycle tests, and offline/inline JS syntax checks passed (exit code 0).
- Scope strictly confined to `hardware-bridge/` (zero root frontend/backend changes, zero `node_modules` committed).

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Implementasikan pengelola USB Serial Arduino Nano dengan auto-detect & auto-reconnect (`hardware-bridge/src/arduino.js`) | `3d23ea3` | ✅ |
| 2 | Bangun Panel Uji Meja interaktif dark-theme 100% offline (`hardware-bridge/public/index.html`) | `fa67203` | ✅ |

## Deviations Applied
- `[Rule 2 - Missing Critical]` `hardware-bridge/src/arduino.js`: Menambahkan fallback ekstraksi `VID_XXXX` dari `pnpId` saat driver Windows tidak mengisi `port.vendorId`, penjagaan stale-port event saat reconnect, serta pengecekan `process.platform === 'win32'` sebelum memanggil `powershell.exe -Command "[console]::beep(1000, 400)"` secara non-blocking (`stdio: 'ignore'`, `windowsHide: true`, `unref()`).
- `[Rule 2 - Missing Critical]` `hardware-bridge/public/index.html`: Menyelaraskan payload `POST /api/entry/print-and-open` ke field snake_case `hardware-bridge/src/escpos.js` (`ticket_number`, `entry_time`, `vehicle_name`, `rate_text`), menggunakan `textContent` murni (tanpa `innerHTML`) pada daftar log & opsi printer, serta menambahkan tick tampilan uptime lokal 1 detik (zero HTTP polling).

## Files Changed
- `hardware-bridge/src/arduino.js` — Menambahkan `ArduinoManager` (`EventEmitter`) dan `ARDUINO_KNOWN_VIDS` (`['0403', '1a86', '10c4', '2341']`) selaras protokol serial `firmware/portal_parkir_controller/portal_parkir_controller.ino` (`115200` baud, `ENTRY_PRESSED`, `OPEN_ENTRY`, `OPEN_EXIT`, `PING`/`PONG`), lengkap dengan auto-detect, auto-reconnect anti-crash (`reconnectIntervalMs: 3000`), proteksi 0-klien WebSocket (tidak membuka portal + emit `'warning'` + beep peringatan non-blocking), `sendCommand()` dengan `\n` + `drain()`, `getStatus()`, dan `stop()`.
- `hardware-bridge/public/index.html` — Antarmuka Panel Uji Meja dark-theme 100% offline (tanpa CDN/font/script eksternal) dengan 3 kartu status real-time (WebSocket, Arduino Nano, Mode Printer Aktif), pengaturan switch instan mode printer (`usb` dropdown + refresh, `lan` IP/port, `simulator`), simulasi operasional gerbang (checkbox default aktif auto print-and-open + 3 tombol cepat), log kejadian real-time (max 100 entri + bersihkan log), dan WebSocket auto-reconnect 2 detik.

## Verification
- `npm --prefix hardware-bridge install`: ✅ Passed (`added 22 packages, and audited 23 packages`, `found 0 vulnerabilities`; `hardware-bridge/node_modules/` di-gitignore dan tidak di-commit).
- `SerialPort.list()` probe (read-only, tanpa membuka port): ✅ Passed (`COM1`, `COM3` FTDI `VID: 0403` terdeteksi).
- Task 1 `<verify>` command (`node -e ... require('./hardware-bridge/src/arduino') ...`): ✅ Passed — exit code 0, output:
  ```text
  [WARN] Tombol ENTRY_PRESSED ditekan saat 0 klien WebSocket aktif — portal TIDAK dibuka!
  [ARDUINO] ENTRY_PRESSED diterima (1 klien WebSocket aktif).
  ARDUINO_MGR_OK
  ```
- Task 1 extra DI lifecycle test (auto-detect VID `0x1A86`, `sendCommand` `OPEN_ENTRY`/`OPEN_EXIT`/`PING` + `\n` + `drain()`, `PONG`, proteksi 0-klien warning, anti-crash `error` USB unplug, reconnect otomatis ke `COM3`, `stop()`): ✅ Passed — exit code 0, output: `ARDUINO_DI_TESTS_OK { statuses: 4, warnings: 1, pongs: 1, written: 3, drained: 3 }`.
- Task 2 `<verify>` command (`node -e ... PANEL_HTML_OK ...`): ✅ Passed — exit code 0, output: `PANEL_HTML_OK 44518` (0 referensi CDN, seluruh endpoint & teks wajib tersedia).
- Task 2 inline JS syntax & URL audit (`vm.Script`): ✅ Passed — exit code 0, output: `INLINE_JS_SYNTAX_OK [ "http://127.0.0.1:3001';" ]` (hanya fallback loopback lokal saat dibuka tanpa HTTP origin).
- Scope & clean tree check (`git diff --stat 9b2fcbf..HEAD`): ✅ Only `hardware-bridge/src/arduino.js` and `hardware-bridge/public/index.html` modified.

## Deferred / Notes
- Tidak membuka `COM3` fisik selama verifikasi otomatis agar tidak memicu reset DTR / relay perangkat keras yang sedang terpasang di host; seluruh jalur open/write/drain/error/reconnect diverifikasi menggunakan Dependency Injection (`SerialPortClass`/`ReadlineParserClass` mock).
- Integrasi end-to-end dengan `hardware-bridge/src/bridge.js`, skrip `.bat`, `README.md`, dan suite `npm test` dijadwalkan pada Wave 3 (`16-4-PLAN.md`).
