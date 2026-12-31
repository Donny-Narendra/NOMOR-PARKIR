---
phase: 16
plan: 2
wave: 2
depends_on:
  - 16-1
files_modified:
  - hardware-bridge/src/printers/lanTransport.js
  - hardware-bridge/src/printers/usbWindowsTransport.js
  - hardware-bridge/src/printers/index.js
  - hardware-bridge/src/simulator.js
autonomous: true
user_setup: []

must_haves:
  truths:
    - "lanTransport.js mengirim raw ESC/POS via TCP socket (net.Socket) dengan timeout printerTimeoutMs, menangani ECONNREFUSED/EHOSTUNREACH/timeout dengan bersih, dan selalu memanggil socket.destroy()"
    - "usbWindowsTransport.js mengirim raw ESC/POS langsung ke winspool.drv (RAW datatype) via PowerShell Add-Type C# RawPrinterHelper tanpa Zadig/node-gyp, menghapus file sementara setelah cetak, dan menolak dengan error deskriptif bila usbPrinterName kosong atau spooler gagal"
    - "listWindowsPrinters() mengembalikan array daftar printer Windows yang terpasang dalam format JSON terstruktur"
    - "printers/index.js merutekan cetak ke mode usb, lan, atau simulator menggunakan 1 sumber buffer ESC/POS yang sama (src/escpos.js)"
    - "simulator.js menjalankan TCP Server 127.0.0.1:9100 yang mengekstrak teks ASCII, isi QR Code 6 digit (1D 28 6B ... 31 50 30), mendeteksi Auto-Cutter (1D 56), dan mencetak pratinjau struk rapi ke terminal"
  artifacts:
    - "hardware-bridge/src/printers/lanTransport.js mengekspor sendRawToTcp({ host, port, buffer, timeoutMs })"
    - "hardware-bridge/src/printers/usbWindowsTransport.js mengekspor sendRawToWindowsPrinter({ printerName, buffer, timeoutMs }) dan listWindowsPrinters()"
    - "hardware-bridge/src/printers/index.js mengekspor printTicket(payload, config), listWindowsPrinters, dan getActivePrinterSummary(config)"
    - "hardware-bridge/src/simulator.js mengekspor parseEscPosBuffer(buffer) dan createSimulatorServer(options) sekaligus dapat dijalankan langsung via npm run simulator"
  key_links:
    - "hardware-bridge/src/printers/index.js memanggil hardware-bridge/src/escpos.js untuk ketiga mode (usb, lan, simulator) sebelum meneruskan Buffer ke transport aktif"
    - "hardware-bridge/src/printers/lanTransport.js dipakai bersama oleh mode lan dan mode simulator"
---

# Plan 16.2: Dual Printer Transport Adapters (`usb`, `lan`, `simulator`) & TCP 9100 Simulator

<objective>
Membangun seluruh lapisan transport printer (`lanTransport.js`, `usbWindowsTransport.js`, dan router `printers/index.js`) yang bersumber dari 1 modul `src/escpos.js`, sekaligus membangun Simulator Printer Thermal LAN TCP Port 9100 (`src/simulator.js`) untuk pengujian tanpa kertas dan pengujian skenario error/fail-safe.

Purpose: Memungkinkan pengujian hari ini menggunakan Printer Thermal USB Windows tanpa mengganti driver (tanpa Zadig), berpindah instan ke Printer Thermal LAN TCP 9100 hanya lewat konfigurasi, dan memverifikasi isi struk + QR Code 6 digit + Auto-Cutter secara otomatis lewat Simulator lokal.
Output: `hardware-bridge/src/printers/lanTransport.js`, `hardware-bridge/src/printers/usbWindowsTransport.js`, `hardware-bridge/src/printers/index.js`, dan `hardware-bridge/src/simulator.js`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- hardware-bridge/config.json
- hardware-bridge/src/escpos.js
</context>

<tasks>

<task type="auto">
  <name>Implementasikan transport printer LAN TCP 9100 dan USB Windows Raw Spooler</name>
  <files>hardware-bridge/src/printers/lanTransport.js, hardware-bridge/src/printers/usbWindowsTransport.js</files>
  <action>
    1. Buat `hardware-bridge/src/printers/lanTransport.js`:
       - Gunakan modul bawaan Node.js `net`.
       - Ekspor `sendRawToTcp({ host, port, buffer, timeoutMs = 3000 })`:
         * Validasi `host` (string non-kosong), `port` (integer 1–65535), dan `Buffer.isBuffer(buffer) && buffer.length > 0`.
         * Buat `new net.Socket()`, set `socket.setTimeout(timeoutMs)`, dan bungkus dalam `Promise` dengan guard `settled` agar resolve/reject tepat 1 kali.
         * Saat `'connect'`: panggil `socket.write(buffer, (writeErr) => { if (writeErr) fail(...); else socket.end(); })`.
         * Saat `'finish'` / `'close'` (tanpa error): selesaikan promise `{ ok: true, bytesSent: buffer.length, host, port }` dan pastikan `socket.destroy()` dipanggil di cleanup.
         * Tangani `'timeout'` (lempar Error deskriptif `Printer TCP timeout setelah ${timeoutMs}ms (${host}:${port})`) dan `'error'` (terjemahkan `ECONNREFUSED`, `EHOSTUNREACH`, `ETIMEDOUT`, `ENOTFOUND` menjadi pesan jelas berbahasa Indonesia + kode error asli), selalu memanggil `socket.destroy()`.
    2. Buat `hardware-bridge/src/printers/usbWindowsTransport.js`:
       - Gunakan `child_process.execFile`, `fs/promises`, `os`, `path`, dan `crypto`.
       - Ekspor `listWindowsPrinters(timeoutMs = 5000)`:
         * Jalankan `powershell.exe` dengan argumen `['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCmd]` yang memanggil `Get-Printer | ForEach-Object { [PSCustomObject]@{ Name = $_.Name; PortName = $_.PortName; DriverName = $_.DriverName; PrinterStatus = "$($_.PrinterStatus)" } } | ConvertTo-Json -Compress`.
         * Parse output stdout dengan aman: jika kosong -> kembalikan `[]`; jika objek tunggal (khas PowerShell 5.1 saat hanya ada 1 printer) -> bungkus jadi `[parsed]`; jika array -> kembalikan langsung.
         * Jika bukan platform `win32`, kembalikan `[]` secara bersih tanpa crash.
       - Ekspor `sendRawToWindowsPrinter({ printerName, buffer, timeoutMs = 5000 })`:
         * Validasi ketat: jika `!printerName || !String(printerName).trim()` -> lempar Error `'Nama Printer USB Windows belum dipilih (usbPrinterName kosong). Pilih printer di Panel Uji Meja atau config.json.'`.
         * Validasi `Buffer.isBuffer(buffer) && buffer.length > 0`.
         * Tulis `buffer` ke file sementara unik di `os.tmpdir()` (mis. `nomor-parkir-raw-${crypto.randomUUID()}.bin`).
         * Jalankan `powershell.exe` dengan `Add-Type` C# `RawPrinterHelper` yang melakukan P/Invoke langsung ke `winspool.drv` (`OpenPrinter`, `StartDocPrinter` dengan `pDataType = "RAW"`, `StartPagePrinter`, `WritePrinter`, `EndPagePrinter`, `EndDocPrinter`, `ClosePrinter`) dan memanggil `RawPrinterHelper.SendFileToPrinter($env:NP_PRINTER_NAME, $env:NP_RAW_FILE)`.
         * Oper nama printer dan path file sementara melalui `env` (`NP_PRINTER_NAME`, `NP_RAW_FILE`) — BUKAN interpolasi string di argumen command — agar aman terhadap spasi/kutip/karakter khusus pada nama printer Windows.
         * Jika `OpenPrinter` atau `WritePrinter` gagal (mengembalikan `false`), lempar exception C# beserta `Marshal.GetLastWin32Error()` agar PowerShell keluar dengan exit code non-zero dan fungsi melempar Error deskriptif (sehingga endpoint `print-and-open` menolak membuka portal).
         * Di blok `finally`, WAJIB hapus file sementara dengan `fs.unlink(tmpFile).catch(() => {})`.
    AVOID: Menggunakan `exec` shell string interpolation untuk nama printer Windows atau lupa memanggil `socket.destroy()` / `fs.unlink()` pada jalur error because dapat menyebabkan command injection, file descriptor leak, atau sampah file `.bin` di `%TEMP%`.
  </action>
  <verify>node -e "const lan = require('./hardware-bridge/src/printers/lanTransport'); const usb = require('./hardware-bridge/src/printers/usbWindowsTransport'); (async () => { const printers = await usb.listWindowsPrinters(); if (!Array.isArray(printers)) process.exit(1); let emptyErr = false; try { await usb.sendRawToWindowsPrinter({ printerName: '', buffer: Buffer.from('A') }); } catch { emptyErr = true; } if (!emptyErr) process.exit(1); console.log('TRANSPORTS_OK printers=' + printers.length); })();"</verify>
  <done>`lanTransport.js` dan `usbWindowsTransport.js` teruji: `listWindowsPrinters()` mengembalikan array valid di Windows, `sendRawToWindowsPrinter` menolak `printerName` kosong dengan error deskriptif, dan `lanTransport.js` mengekspor `sendRawToTcp`.</done>
</task>

<task type="auto">
  <name>Buat router printer (src/printers/index.js) menggunakan satu sumber ESC/POS</name>
  <files>hardware-bridge/src/printers/index.js</files>
  <action>
    Buat `hardware-bridge/src/printers/index.js`:
    1. Import `buildTicketBuffer` dari `../escpos`, `sendRawToTcp` dari `./lanTransport`, dan `{ sendRawToWindowsPrinter, listWindowsPrinters }` dari `./usbWindowsTransport`.
    2. Ekspor konstanta `VALID_PRINTER_MODES = ['usb', 'lan', 'simulator']`.
    3. Ekspor `getActivePrinterSummary(config)`:
       - Mengembalikan objek status terstruktur sesuai `config.printerMode`:
         * `mode`: `config.printerMode`
         * `target`: untuk `usb` -> `config.usbPrinterName || '(Belum dipilih)'`; untuk `lan` -> `${config.lanPrinterHost}:${config.lanPrinterPort}`; untuk `simulator` -> `${config.simulatorHost}:${config.simulatorPort}`
         * `usbPrinterName`, `lanPrinterHost`, `lanPrinterPort`, `simulatorHost`, `simulatorPort`, `printerTimeoutMs`
    4. Ekspor `async printTicket(payload, config)`:
       - Bentuk buffer ESC/POS melalui 1 sumber tunggal: `const buffer = buildTicketBuffer(payload, { siteName: config.siteName, lostTicketFine: config.lostTicketFine });`.
       - Rute berdasarkan `config.printerMode`:
         * `'usb'` -> panggil `sendRawToWindowsPrinter({ printerName: config.usbPrinterName, buffer, timeoutMs: Math.max(config.printerTimeoutMs || 3000, 5000) })`
         * `'lan'` -> panggil `sendRawToTcp({ host: config.lanPrinterHost, port: config.lanPrinterPort, buffer, timeoutMs: config.printerTimeoutMs || 3000 })`
         * `'simulator'` -> panggil `sendRawToTcp({ host: config.simulatorHost || '127.0.0.1', port: config.simulatorPort || 9100, buffer, timeoutMs: config.printerTimeoutMs || 3000 })`
         * Mode tidak dikenal -> lempar Error deskriptif.
       - Kembalikan `{ ok: true, mode: config.printerMode, target, bytesSent: buffer.length }`.
    5. Ekspor `{ printTicket, listWindowsPrinters, getActivePrinterSummary, VALID_PRINTER_MODES }`.
    AVOID: Membentuk perintah ESC/POS terpisah di dalam `usbWindowsTransport.js` atau `lanTransport.js` because melanggar constraint satu sumber ESC/POS.
  </action>
  <verify>node -e "const p = require('./hardware-bridge/src/printers'); const s1 = p.getActivePrinterSummary({ printerMode: 'usb', usbPrinterName: 'POS-80', lanPrinterHost: '192.168.1.200', lanPrinterPort: 9100, simulatorHost: '127.0.0.1', simulatorPort: 9100 }); const s2 = p.getActivePrinterSummary({ printerMode: 'lan', lanPrinterHost: '192.168.1.200', lanPrinterPort: 9100 }); const s3 = p.getActivePrinterSummary({ printerMode: 'simulator', simulatorHost: '127.0.0.1', simulatorPort: 9100 }); if (s1.target !== 'POS-80' || s2.target !== '192.168.1.200:9100' || s3.target !== '127.0.0.1:9100') process.exit(1); console.log('ROUTER_OK');"</verify>
  <done>`hardware-bridge/src/printers/index.js` merutekan seluruh 3 mode (`usb`, `lan`, `simulator`) melalui satu sumber `src/escpos.js` dan mengekspos `printTicket`, `listWindowsPrinters`, serta `getActivePrinterSummary`.</done>
</task>

<task type="auto">
  <name>Implementasikan Simulator Printer Thermal LAN TCP 9100 (src/simulator.js)</name>
  <files>hardware-bridge/src/simulator.js</files>
  <action>
    Buat `hardware-bridge/src/simulator.js`:
    1. Implementasikan parser presisi `parseEscPosBuffer(buffer)`:
       - Terima `Buffer` mentah ESC/POS.
       - Scan byte-per-byte agar urutan kontrol ESC/POS tidak mengotori ekstraksi teks ASCII:
         * Deteksi `GS ( k` (`0x1d 0x28 0x6b`): baca `pL = buf[i + 3]`, `pH = buf[i + 4]`, `paramLen = pL + (pH << 8)`. Jika `buf[i + 5] === 0x31 && buf[i + 6] === 0x50 && buf[i + 7] === 0x30` (store QR data), ekstrak `qrData = buf.subarray(i + 8, i + 5 + paramLen).toString('ascii')` dan simpan ke array `qrCodes`. Lompat seluruh paket `GS ( k` sebesar `5 + paramLen` byte.
         * Deteksi `GS V` (`0x1d 0x56`): set `hasAutoCutter = true`. Jika `buf[i + 2] === 0x41 || buf[i + 2] === 0x42` (mode `A`/`B` 4-byte seperti `GS V 66 0` atau `GS V 65 3`), lompat 4 byte; selain itu lompat 3 byte.
         * Lewati perintah 2-byte (`ESC @`) dan 3-byte umum (`ESC a n`, `ESC E n`, `ESC d n`, `GS ! n`, `ESC ! n`, `ESC M n`) tanpa memasukkannya ke teks ASCII.
         * Kumpulkan karakter ASCII terbaca (`0x20..0x7E`), `\n` (`0x0A`), dan abaikan `\r` (`0x0D`).
       - Kembalikan `{ textLines, rawText, qrCodes, primaryQrCode: qrCodes[0] || null, hasAutoCutter, byteLength: buffer.length }`.
    2. Implementasikan `formatReceiptPreview(jobNumber, timestamp, parsed)` yang membentuk tampilan terminal rapi dengan bingkai ASCII jelas berisi:
       - Header job (`JOB #N`, timestamp, ukuran byte)
       - Pratinjau teks struk per baris
       - Baris eksplisit `[QR CODE 6 DIGIT]: <primaryQrCode || TIDAK TERDETEKSI>`
       - Baris eksplisit `[AUTO-CUTTER]: <TERDETEKSI (GS V) || TIDAK TERDETEKSI>`
    3. Implementasikan `createSimulatorServer({ host = '127.0.0.1', port = 9100, silent = false, onJob } = {})`:
       - Buat `net.createServer`, kumpulkan chunk data tiap koneksi socket ke array `chunks`, lalu saat `'end'` / `'close'` (jika total byte > 0):
         * Gabungkan `Buffer.concat(chunks)`, increment `jobCounter`, parse via `parseEscPosBuffer(fullBuffer)`.
         * Simpan job ke riwayat internal `jobs`, panggil callback `onJob(job)` bila diberikan, dan cetak `formatReceiptPreview(...)` ke `console.log` bila `!silent`.
       - Tangani `socket.on('error', ...)` tanpa mematikan server.
       - Kembalikan `{ server, jobs, start(), stop() }`.
    4. Jika dijalankan langsung (`require.main === module`): baca `simulatorHost` & `simulatorPort` dari `../config.json` (fallback `127.0.0.1:9100`), jalankan server, dan tangani `SIGINT`/`SIGTERM` dengan bersih.
    AVOID: Menggunakan regex sederhana untuk mengekstrak teks/QR dari buffer biner because byte panjang `pL`/`pH` atau parameter perintah ESC/POS bisa berisi angka/huruf ASCII (`0x31` = `'1'`, `0x42` = `'B'`) yang merusak teks struk jika tidak dilompati berdasarkan protokol byte.
  </action>
  <verify>node -e "const { buildTicketBuffer } = require('./hardware-bridge/src/escpos'); const { sendRawToTcp } = require('./hardware-bridge/src/printers/lanTransport'); const { createSimulatorServer } = require('./hardware-bridge/src/simulator'); (async () => { const sim = createSimulatorServer({ host: '127.0.0.1', port: 0, silent: true }); const addr = await sim.start(); const buf = buildTicketBuffer({ ticket_number: '119999', site_name: 'PARKIR WISATA' }); await sendRawToTcp({ host: '127.0.0.1', port: addr.port, buffer: buf, timeoutMs: 3000 }); await new Promise(r => setTimeout(r, 100)); await sim.stop(); if (sim.jobs.length !== 1 || sim.jobs[0].parsed.primaryQrCode !== '119999' || !sim.jobs[0].parsed.hasAutoCutter) process.exit(1); console.log('SIMULATOR_E2E_OK', sim.jobs[0].parsed.primaryQrCode); })();"</verify>
  <done>Simulator TCP 9100 menerima buffer ESC/POS dari `lanTransport.js`, mengekstrak teks bersih, membaca `[QR CODE 6 DIGIT]` = `119999`, dan mendeteksi `[AUTO-CUTTER]` secara akurat.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `lanTransport.js` dan `usbWindowsTransport.js` terverifikasi (termasuk `listWindowsPrinters()` dan validasi `usbPrinterName` kosong)
- [ ] `printers/index.js` merutekan `usb`, `lan`, dan `simulator` melalui satu sumber `src/escpos.js`
- [ ] `simulator.js` menerima payload dari `lanTransport.js` dan mengekstrak QR Code 6 digit + status Auto-Cutter dengan tepat
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
