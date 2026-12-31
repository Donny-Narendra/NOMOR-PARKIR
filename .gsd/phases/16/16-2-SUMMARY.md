---
phase: 16
plan: 2
completed_at: 2026-12-31T18:52:00+07:00
duration_minutes: 3
---

# Summary: Plan 16.2 — Dual Printer Transport Adapters (`usb`, `lan`, `simulator`) & TCP 9100 Simulator

## Results
- 3 tasks completed and committed atomically (1 commit per task)
- All verifications passed empirically on Windows PowerShell 5.1 + Node.js v24.21.0
- Scope strictly isolated inside `hardware-bridge/`; zero changes to root frontend/backend files
- All 3 printer modes (`usb`, `lan`, `simulator`) route through the single ESC/POS source (`hardware-bridge/src/escpos.js`)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Implementasikan transport printer LAN TCP 9100 (`lanTransport.js`) dan USB Windows Raw Spooler (`usbWindowsTransport.js`) | `4e8cdc6` | ✅ |
| 2 | Buat router printer (`src/printers/index.js`) menggunakan satu sumber ESC/POS | `20cca49` | ✅ |
| 3 | Implementasikan Simulator Printer Thermal LAN TCP 9100 (`src/simulator.js`) | `c4b929d` | ✅ |

## Deviations Applied
- [Rule 1 - Bug] Di `hardware-bridge/src/printers/usbWindowsTransport.js`, `LIST_PRINTERS_PS` awalnya menggabungkan baris array dengan `'; '` sehingga menghasilkan `[PSCustomObject]@{; Name = ...}` (error `IncompleteHashLiteral` di PowerShell 5.1). Diperbaiki menjadi string PowerShell satu baris yang valid dan diverifikasi ulang (`TRANSPORTS_OK printers=4`).

## Files Changed
- `hardware-bridge/src/printers/lanTransport.js` — Ekspor `sendRawToTcp({ host, port, buffer, timeoutMs })` menggunakan `net.Socket` dengan validasi input, guard `settled`, timeout, terjemahan error Bahasa Indonesia (`ECONNREFUSED`, `EHOSTUNREACH`, `ETIMEDOUT`, `ENOTFOUND`), grace window singkat pasca `finish` untuk printer LAN half-open, dan `socket.destroy()` pada setiap jalur keluar.
- `hardware-bridge/src/printers/usbWindowsTransport.js` — Ekspor `listWindowsPrinters(timeoutMs)` (JSON array aman untuk 0/1/N printer di PowerShell 5.1, return `[]` di non-Windows) dan `sendRawToWindowsPrinter({ printerName, buffer, timeoutMs })` via P/Invoke `winspool.drv` (`OpenPrinterW`, `StartDocPrinterW` dengan `pDataType = "RAW"`, `StartPagePrinter`, `WritePrinter`, `EndPagePrinter`, `EndDocPrinter`, `ClosePrinter`) melalui `env` (`NP_PRINTER_NAME`, `NP_RAW_FILE`) tanpa interpolasi command string serta pembersihan file sementara di `finally`.
- `hardware-bridge/src/printers/index.js` — Ekspor `VALID_PRINTER_MODES`, `getActivePrinterSummary(config)`, `printTicket(payload, config)`, dan re-ekspor `listWindowsPrinters`; membentuk buffer tunggal lewat `buildTicketBuffer` dari `../escpos` sebelum merutekan ke `usb`, `lan`, atau `simulator`.
- `hardware-bridge/src/simulator.js` — Ekspor `parseEscPosBuffer(buffer)`, `formatReceiptPreview(jobNumber, timestamp, parsed)`, dan `createSimulatorServer(options)` sekaligus mendukung eksekusi langsung `node src/simulator.js` (membaca `simulatorHost`/`simulatorPort` dari `config.json` dengan fallback `127.0.0.1:9100`). Parser byte-per-byte melewati `GS ( k` (dan mengekstrak payload QR `31 50 30`), `GS V` (mendeteksi Auto-Cutter 3-byte/4-byte), `ESC @`, serta perintah 3-byte `ESC`/`GS` umum.

## Must-Haves Verification
- `lanTransport.js` mengirim raw ESC/POS via `net.Socket` dengan `printerTimeoutMs`, menangani `ECONNREFUSED`/timeout, dan selalu memanggil `socket.destroy()`: ✅ Passed
- `usbWindowsTransport.js` mengirim raw ESC/POS ke `winspool.drv` (`RAW`) via `Add-Type` C# `RawPrinterHelper` tanpa Zadig/node-gyp, menghapus file sementara setelah cetak, dan menolak `usbPrinterName` kosong / kegagalan spooler dengan error deskriptif: ✅ Passed
- `listWindowsPrinters()` mengembalikan array daftar printer Windows terpasang dalam JSON terstruktur: ✅ Passed
- `printers/index.js` merutekan `usb`, `lan`, dan `simulator` dari satu sumber buffer `src/escpos.js`: ✅ Passed
- `simulator.js` menjalankan TCP Server (`127.0.0.1:9100` / dinamis untuk uji), mengekstrak teks ASCII bersih, isi QR Code 6 digit, mendeteksi Auto-Cutter (`GS V`), dan mencetak pratinjau struk rapi: ✅ Passed

## Verification Outputs
- Task 1 (`listWindowsPrinters` + empty `printerName` rejection):
  - `TRANSPORTS_OK printers=4` (exit code 0)
- Task 1 extra check (`RawPrinterHelper` C# compilation + `OpenPrinter` failure + temp file cleanup):
  - `RAW_PRINT_ERR: Gagal mencetak RAW ESC/POS ke printer Windows "__NON_EXISTENT_PRINTER_TEST__": Exception calling "SendFileToPrinter" with "2" argument(s): "OpenPrinter gagal untuk '__NON_EXISTENT_`
  - `LEAKED_TMP: 0` (exit code 0)
- Task 2 (`getActivePrinterSummary` across `usb`, `lan`, `simulator`):
  - `ROUTER_OK` (exit code 0)
- Task 2 extra check (`VALID_PRINTER_MODES` + invalid mode rejection):
  - `ROUTER_VALIDATION_OK` (exit code 0)
- Task 3 (`buildTicketBuffer` -> `sendRawToTcp` -> `createSimulatorServer`):
  - `SIMULATOR_E2E_OK 119999` (exit code 0)
- Task 3 extra check (`printTicket` `simulator` mode + `formatReceiptPreview` + `ECONNREFUSED` when simulator stopped):
  - `PRINT_RES: {"ok":true,"mode":"simulator","target":"127.0.0.1:52286","bytesSent":431}`
  - Preview menampilkan `[QR CODE 6 DIGIT]: 220045`, `[AUTO-CUTTER]: TERDETEKSI (GS V)`, `Masuk: 31/12/26 12.00 WIB`, dan `DENDA KARCIS HILANG: Rp 25.000` tanpa byte kontrol bocor.
  - `REFUSED: ECONNREFUSED:Koneksi ke printer TCP ditolak (127.0.0.1:52286) [ECONNREFUSED]. Pastikan printer/simulator aktif.` (exit code 0)

## Notes / Deferred
- `hardware-bridge/src/bridge.js`, `start-simulator.bat`, dan `npm test` otomatis akan diselesaikan pada Plan 16.4 (sesuai rencana wave).
