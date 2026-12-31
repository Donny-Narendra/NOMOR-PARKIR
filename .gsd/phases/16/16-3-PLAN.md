---
phase: 16
plan: 3
wave: 2
depends_on:
  - 16-1
files_modified:
  - hardware-bridge/src/arduino.js
  - hardware-bridge/public/index.html
autonomous: true
user_setup: []

must_haves:
  truths:
    - "arduino.js menghubungkan ke arduinoPort (COM3, 115200 bps) dengan auto-detect VID USB-Serial (0403, 1a86, 10c4, 2341) bila port default tidak ditemukan dan autoDetectArduino: true"
    - "arduino.js tahan crash (anti-crash) saat kabel USB tercabut atau port sibuk, memancarkan status connected: false, dan otomatis mencoba sambung ulang setiap reconnectIntervalMs (3000 ms)"
    - "arduino.js membaca baris ENTRY_PRESSED (selaras firmware portal_parkir_controller.ino): broadcast saat >=1 klien WebSocket aktif, atau TIDAK membuka portal + log peringatan + bunyikan beep peringatan saat 0 klien WebSocket aktif"
    - "arduino.js menyediakan sendCommand('OPEN_ENTRY') dan sendCommand('OPEN_EXIT') yang menulis teks diikuti \\n lalu drain()"
    - "public/index.html menyajikan Panel Uji Meja kontras tinggi (dark theme) 100% offline dengan Status Real-Time, Pengaturan Mode Printer (USB dropdown + LAN IP/Port + Simulator), Simulasi Gerbang (checkbox auto print-and-open + 3 tombol cepat), dan Log Kejadian Real-Time"
  artifacts:
    - "hardware-bridge/src/arduino.js mengekspor ArduinoManager (EventEmitter) dan ARDUINO_KNOWN_VIDS"
    - "hardware-bridge/public/index.html bebas dependensi CDN/eksternal dan terhubung ke seluruh REST API & WebSocket bridge"
  key_links:
    - "hardware-bridge/src/arduino.js selaras penuh dengan protokol serial 115200 baud di firmware/portal_parkir_controller/portal_parkir_controller.ino (ENTRY_PRESSED, OPEN_ENTRY, OPEN_EXIT, PING)"
    - "hardware-bridge/public/index.html memanggil ws://127.0.0.1:3001 serta endpoint GET /api/status, GET /api/printers/usb, POST /api/config/printer, POST /api/entry/print-and-open, POST /api/printer/test, POST /api/gate/open-entry, dan POST /api/gate/open-exit"
---

# Plan 16.3: Arduino Serial Manager (`src/arduino.js`) & Panel Uji Meja Offline (`public/index.html`)

<objective>
Membangun pengelola koneksi USB Serial Arduino Nano yang tahan banting untuk operasi loket 24/7 (`hardware-bridge/src/arduino.js`) serta antarmuka Panel Uji Meja dark-theme 100% offline (`hardware-bridge/public/index.html`) agar petugas dan teknisi dapat memantau status, berpindah mode printer USB/LAN/Simulator secara instan, dan menguji tombol arcade + relay gerbang dari browser tanpa mengedit file manual.

Purpose: Menyediakan keandalan komunikasi serial Arduino (auto-detect, auto-reconnect, proteksi 0-klien) dan alat uji meja yang intuitif di PC loket Windows.
Output: `hardware-bridge/src/arduino.js` dan `hardware-bridge/public/index.html`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- firmware/portal_parkir_controller/portal_parkir_controller.ino
- hardware-bridge/config.json
</context>

<tasks>

<task type="auto">
  <name>Implementasikan pengelola USB Serial Arduino Nano dengan auto-detect & auto-reconnect (src/arduino.js)</name>
  <files>hardware-bridge/src/arduino.js</files>
  <action>
    Buat `hardware-bridge/src/arduino.js` berbasis `EventEmitter` dengan ketahanan 24/7 dan dukungan dependency injection (untuk kemudahan pengujian otomatis tanpa Arduino fisik):
    1. Ekspor konstanta `ARDUINO_KNOWN_VIDS = ['0403', '1a86', '10c4', '2341']` (FTDI, CH340, CP210x, Arduino resmi — bandingkan secara lowercase setelah strip prefix `0x`).
    2. Buat class `ArduinoManager extends EventEmitter`:
       - Konstruktor menerima `{ config, getActiveClientCount, SerialPortClass, ReadlineParserClass, triggerWarningBeep, logger }` dengan default menggunakan `{ SerialPort, ReadlineParser } = require('serialport')`.
       - Simpan state: `connected: false`, `activePort: null`, `baudRate: config.arduinoBaudRate || 115200`, `lastError: null`, `stopped: false`, `reconnectTimer: null`.
       - Metode `async resolveTargetPort()`:
         * Panggil `await SerialPortClass.list()` dalam `try/catch`.
         * Jika `config.arduinoPort` (mis. `COM3`) ditemukan pada daftar port (case-insensitive), pilih port tersebut.
         * Jika tidak ditemukan dan `config.autoDetectArduino !== false`, pindai port yang memiliki `vendorId` cocok dengan `ARDUINO_KNOWN_VIDS` (`0403`, `1a86`, `10c4`, `2341`).
         * Jika tetap tidak ditemukan, kembalikan `null` (catat status tanpa crash dan jadwalkan reconnect).
       - Metode `async connect()`:
         * Cegah concurrent connect attempt (guard `connecting`).
         * Resolve port; jika tidak ada port, update status `connected = false`, emit `'status'`, dan panggil `scheduleReconnect()`.
         * Buka `new SerialPortClass({ path: targetPort, baudRate, autoOpen: false })`, pasang `ReadlineParserClass({ delimiter: '\n' })`.
         * Pasang listener `'error'` dan `'close'` SEBELUM `port.open(...)` agar unhandled error event tidak pernah mematikan proses Node.js!
         * Pada `'open'`: set `connected = true`, `activePort = targetPort`, `lastError = null`, emit `'status'`.
         * Pada `'close'` atau `'error'`: bersihkan reference port, set `connected = false`, `lastError = err?.message || 'Koneksi terputus'`, emit `'status'`, dan jadwalkan `scheduleReconnect()` setiap `config.reconnectIntervalMs || 3000` ms (kecuali jika `stopped === true`).
       - Pemrosesan baris masuk dari `ReadlineParser` (`handleIncomingLine(rawLine)`):
         * Trim `\r`, spasi, dan tab.
         * Jika baris === `'ENTRY_PRESSED'`:
           - Cek `const clientCount = typeof this.getActiveClientCount === 'function' ? this.getActiveClientCount() : 0;`.
           - Jika `clientCount >= 1`: emit `'entry_pressed'` dengan `{ type: 'ENTRY_PRESSED', timestamp: new Date().toISOString() }`.
           - Jika `clientCount === 0` (browser aplikasi tertutup): JANGAN emit buka portal dan JANGAN kirim `OPEN_ENTRY`; catat peringatan jelas di log (`[WARN] Tombol ENTRY_PRESSED ditekan saat 0 klien WebSocket aktif — portal TIDAK dibuka!`), emit `'warning'`, dan panggil `playWarningBeep()` yang menulis `\x07` ke `process.stdout` serta memicu `powershell.exe -NoProfile -NonInteractive -Command "[console]::beep(1000, 400)"` secara non-blocking (`spawn`/`execFile` dengan `unref` & tangkap error).
         * Jika baris === `'PONG'`: emit `'pong'`.
       - Metode `async sendCommand(command)`:
         * Validasi `command` non-empty string (`OPEN_ENTRY`, `OPEN_EXIT`, `PING`).
         * Jika `!this.connected || !this.port || !this.port.isOpen`, lempar Error deskriptif (`Arduino belum terhubung (${this.config.arduinoPort || 'COM3'}).`).
         * Tulis `${command.trim()}\n` via `this.port.write(...)` lalu tunggu `this.port.drain(...)` dalam `Promise` sebelum resolve `{ ok: true, command, port: this.activePort }`.
       - Metode `getStatus()` mengembalikan `{ connected, activePort, configuredPort: config.arduinoPort, baudRate, autoDetect: Boolean(config.autoDetectArduino), lastError }`.
       - Metode `async stop()` membersihkan timer reconnect dan menutup port serial dengan aman.
    AVOID: Membiarkan event `'error'` pada `SerialPort` tidak tertangani atau memanggil PowerShell beep secara sinkron (`execFileSync`) because unhandled error akan mematikan bridge Node.js dan exec sinkron akan membekukan event loop HTTP/WS selama 400ms.
  </action>
  <verify>node -e "const { ArduinoManager, ARDUINO_KNOWN_VIDS } = require('./hardware-bridge/src/arduino'); (async () => { let beeps = 0; let events = 0; const mgr = new ArduinoManager({ config: { arduinoPort: 'COM99', arduinoBaudRate: 115200, autoDetectArduino: true, reconnectIntervalMs: 3000 }, getActiveClientCount: () => 0, triggerWarningBeep: () => { beeps++; } }); mgr.on('entry_pressed', () => { events++; }); mgr.handleIncomingLine('ENTRY_PRESSED\r'); if (beeps !== 1 || events !== 0 || ARDUINO_KNOWN_VIDS.length !== 4) process.exit(1); mgr.getActiveClientCount = () => 1; mgr.handleIncomingLine('ENTRY_PRESSED'); if (events !== 1) process.exit(1); console.log('ARDUINO_MGR_OK'); })();"</verify>
  <done>`hardware-bridge/src/arduino.js` menangani auto-detect 4 VID, auto-reconnect anti-crash, proteksi 0-klien (tidak membuka portal + memicu beep peringatan), broadcast `ENTRY_PRESSED` saat >=1 klien, dan `sendCommand` dengan `\n` + `drain()`.</done>
</task>

<task type="auto">
  <name>Bangun Panel Uji Meja interaktif dark-theme 100% offline (public/index.html)</name>
  <files>hardware-bridge/public/index.html</files>
  <action>
    Buat `hardware-bridge/public/index.html` sebagai halaman tunggal (HTML + CSS + vanilla JS inline) yang bersih, kontras tinggi (dark theme Slate/Zinc seperti cockpit hardware), responsif, dan 100% bebas dependensi eksternal/CDN:
    1. **Header & Kartu Status Real-Time (3 kartu / badge jelas):**
       - Status WebSocket (`Terhubung` hijau / `Menyambung ulang...` amber / `Terputus` merah) + jumlah klien aktif & uptime bridge.
       - Status Arduino (`Terhubung di COMx @ 115200` hijau / `Terputus` merah + pesan error terakhir bila ada).
       - Mode Printer Aktif (menampilkan badge `USB Thermal`, `LAN TCP 9100`, atau `Simulator LAN` beserta target aktif).
    2. **Kartu Pengaturan Mode Printer (Switch Instan Tanpa Edit File):**
       - 3 pilihan radio/tab kontras tinggi:
         * `usb` — **Printer Thermal USB (Windows)**
         * `lan` — **Printer Thermal LAN (TCP 9100)**
         * `simulator` — **Simulator LAN (127.0.0.1:9100)**
       - Bagian kondisional untuk mode `usb`:
         * Dropdown `<select id="usbPrinterSelect">` diisi dari `GET /api/printers/usb` (menampilkan `Name (PortName - PrinterStatus)`), plus opsi fallback bila `usbPrinterName` tersimpan belum ada di daftar.
         * Tombol **"Refresh Daftar Printer"** yang memanggil ulang `GET /api/printers/usb`.
       - Bagian kondisional untuk mode `lan`:
         * Input **IP Printer** (`lanPrinterHost`, default `192.168.1.200`) dan **Port** (`lanPrinterPort`, default `9100`, `type="number"`).
       - Bagian info untuk mode `simulator`: menampilkan target `127.0.0.1:9100` dan petunjuk singkat menjalankan `start-simulator.bat`.
       - Tombol utama **"Simpan Mode Printer"** yang memanggil `POST /api/config/printer`, menampilkan status sukses/gagal, dan memperbarui kartu status.
    3. **Kartu Simulasi Operasional Gerbang:**
       - Checkbox **aktif secara default (`checked`)**: *"Otomatis Cetak Karcis 6 Digit & Buka Portal Masuk (CH1) saat Tombol Arcade ditekan"*.
       - Ketika WebSocket menerima pesan `{ type: "ENTRY_PRESSED", timestamp }`:
         * Catat ke Log Kejadian Real-Time.
         * Jika checkbox aktif -> langsung buat nomor karcis uji 6 digit (format `11` + 4 digit urut/acak `0001`–`9999`) dan panggil `POST /api/entry/print-and-open`, lalu catat hasil (sukses cetak + buka CH1, atau gagal HTTP 502 fail-safe portal tetap tertutup) di log!
       - 3 tombol uji cepat berdesain kontras tinggi:
         * **"Tes Cetak Karcis (QR 6 Digit)"** -> `POST /api/printer/test`
         * **"Tes Buka Masuk (CH1)"** -> `POST /api/gate/open-entry`
         * **"Simulasi Bayar & Buka Keluar (CH2)"** -> `POST /api/gate/open-exit`
    4. **Kartu Log Kejadian Real-Time:**
       - Daftar log scrollable (terbaru di atas, maksimal 100 entri + tombol "Bersihkan Log") menampilkan timestamp lokal (`HH:mm:ss`), kategori badge (`WS`, `ARDUINO`, `PRINTER`, `GATE`, `CONFIG`, `ERROR`), dan pesan detail respons.
    5. **Koneksi WebSocket Auto-Reconnect:**
       - Terhubung otomatis ke `ws://${window.location.host}` (fallback `ws://127.0.0.1:3001`), memproses pesan `STATUS` dan `ENTRY_PRESSED`, serta otomatis reconnect setiap 2 detik jika bridge restart.
    AVOID: Memuat Google Fonts, CDN Tailwind, atau script eksternal apa pun di `public/index.html` because Panel Uji Meja wajib jalan 100% offline di PC loket tanpa internet.
  </action>
  <verify>node -e "const fs = require('fs'); const html = fs.readFileSync('./hardware-bridge/public/index.html', 'utf8'); const hasCdn = /https?:\/\/(cdn|fonts|unpkg|jsdelivr)/i.test(html); const required = ['/api/status', '/api/printers/usb', '/api/config/printer', '/api/entry/print-and-open', '/api/printer/test', '/api/gate/open-entry', '/api/gate/open-exit', 'ENTRY_PRESSED', 'Simpan Mode Printer', 'Tes Cetak Karcis', 'Tes Buka Masuk', 'Simulasi Bayar']; const missing = required.filter(s => !html.includes(s)); if (hasCdn || missing.length > 0) { console.error({ hasCdn, missing }); process.exit(1); } console.log('PANEL_HTML_OK', html.length);"</verify>
  <done>`hardware-bridge/public/index.html` 100% offline (tanpa CDN), memuat seluruh 4 kartu (Status Real-Time, Pengaturan Mode Printer, Simulasi Operasional Gerbang, dan Log Kejadian Real-Time) serta terhubung ke seluruh endpoint REST dan event WebSocket bridge.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `hardware-bridge/src/arduino.js` mendukung auto-detect 4 VID, auto-reconnect anti-crash, proteksi 0-klien dengan beep peringatan, dan `sendCommand` + `drain()`
- [ ] `hardware-bridge/public/index.html` 100% offline tanpa referensi CDN dan memuat seluruh fitur Panel Uji Meja
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
