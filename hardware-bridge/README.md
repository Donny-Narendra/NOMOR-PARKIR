# NOMOR-PARKIR — Local Hardware Bridge & Simulator Printer Thermal

Folder `hardware-bridge/` adalah layanan jembatan lokal **100% terisolasi** untuk PC loket Windows yang menghubungkan aplikasi web **NOMOR-PARKIR** (Cloudflare Pages) dengan perangkat keras fisik loket secara offline:

- **Arduino Nano Gate Controller** (`COM3`, `115200` baud, auto-detect VID USB-Serial umum: FTDI, CH340, CP210x, Arduino).
- **Dual Printer Mode (satu sumber ESC/POS di `src/escpos.js`)**:
  - `usb`: Printer Thermal USB menggunakan **driver bawaan standar Windows** via **Windows Raw Spooler (`winspool.drv` datatype `RAW`)**.
  - `lan`: Printer Thermal LAN TCP raw port `9100` (mis. `192.168.1.200:9100`).
  - `simulator`: Simulator Printer Thermal TCP `127.0.0.1:9100` untuk pengujian tanpa kertas.
- **Prinsip Fail-Safe Cetak-Baru-Buka**: pada `POST /api/entry/print-and-open`, bridge **selalu** menyelesaikan pengiriman cetak ke printer terlebih dahulu. Jika printer mati, timeout, belum dipilih, atau simulator tidak aktif, bridge mengembalikan **HTTP `502`** dan **tidak pernah** mengirim `OPEN_ENTRY` ke Arduino sehingga palang masuk tetap tertutup.
- **Keamanan Lokal**: HTTP & WebSocket hanya mendengarkan pada loopback `127.0.0.1:3001` (bukan `0.0.0.0`) dengan CORS dan `Access-Control-Allow-Private-Network: true` khusus origin `https://nomor-parkir.pages.dev`, `https://*.nomor-parkir.pages.dev`, `http://localhost:*`, dan `http://127.0.0.1:*`.

## Persyaratan

- **Windows 10 / 11** di PC loket.
- **Node.js LTS** (versi 18 atau lebih baru, disarankan 20/22 LTS).
- Driver standar printer thermal USB dari pabrikan (untuk mode `usb`).
- Arduino Nano terhubung via USB (opsional saat menguji printer/simulator saja; bridge tetap berjalan dan melakukan reconnect otomatis setiap 3 detik).

---

## 1. Instalasi Awal

1. Buka PowerShell atau Command Prompt di folder proyek:
   ```powershell
   cd hardware-bridge
   npm install
   ```
2. Untuk operasional harian, cukup klik ganda **`start-bridge.bat`**.
   - Jika folder `node_modules` belum tersedia, `start-bridge.bat` akan otomatis menjalankan `npm install`.
3. Buka browser dan akses Panel Uji Meja di **`http://127.0.0.1:3001`**.

> **Catatan Isolasi**: Seluruh kode, dependensi (`serialport`, `ws`), dan konfigurasi berada di dalam `hardware-bridge/`. Tidak ada perubahan pada kode Cloudflare Pages (`src/`, `functions/`, `migrations/`, maupun `package.json` di root).

---

## 2. Cara Uji & Memilih Printer Thermal USB (Windows)

Mode `usb` menggunakan Windows Raw Spooler (`winspool.drv`) sehingga Anda cukup memakai **driver bawaan standar Windows** yang sudah terpasang (tanpa mengganti driver USB).

1. Pastikan printer thermal USB menyala dan muncul di **Settings → Bluetooth & devices → Printers & scanners**.
2. Klik ganda **`start-bridge.bat`**, lalu buka **`http://127.0.0.1:3001`**.
3. Pada kartu **Pengaturan Mode Printer**, pilih radio **USB Thermal**.
4. Klik tombol **Refresh Daftar Printer**.
5. Pilih nama printer thermal Anda dari dropdown **Printer Thermal USB (Windows)**.
6. Klik **Simpan Mode Printer** (pilihan langsung tersimpan permanen di `hardware-bridge/config.json` dan disiarkan ke WebSocket).
7. Klik **Tes Cetak Karcis (QR 6 Digit)** untuk mencetak karcis uji `#119999` (tanpa memicu relay Arduino).

---

## 3. Cara Uji Menggunakan Simulator Printer LAN (Tanpa Kertas)

Simulator menampilkan pratinjau struk ASCII lengkap beserta deteksi **QR Code 6 digit** dan perintah **Auto-Cutter (`GS V`)** langsung di terminal.

1. Klik ganda **`start-simulator.bat`** (membuka server TCP di `127.0.0.1:9100`).
2. Di Panel Uji Meja (`http://127.0.0.1:3001`), pilih mode **Simulator LAN**, lalu klik **Simpan Mode Printer**.
3. Klik **Tes Cetak Karcis (QR 6 Digit)** — periksa jendela terminal Simulator untuk memastikan karcis `#119999`, teks `PARKIR WISATA`, `[QR CODE 6 DIGIT]`, dan `[AUTO-CUTTER]: TERDETEKSI (GS V)` muncul.
4. **Uji Fail-Safe HTTP 502 (Wajib)**:
   - Tutup jendela **`start-simulator.bat`**.
   - Jalankan `POST http://127.0.0.1:3001/api/entry/print-and-open` (atau aktifkan tombol arcade dengan checkbox otomatis cetak aktif).
   - Bridge akan mengembalikan **HTTP `502`** dan mencatat bahwa portal masuk **tetap tertutup** (perintah `OPEN_ENTRY` tidak terkirim ke Arduino).

---

## 4. Cara Migrasi ke Printer Thermal LAN (TCP Port 9100)

Saat loket beralih dari Printer USB ke Printer Thermal LAN (Ethernet/Wi-Fi), **tidak ada satu baris kode pun yang perlu diubah**.

1. Hubungkan printer thermal LAN ke router/switch yang sama dengan PC loket dan catat IP statis printer (contoh: `192.168.1.200`, port TCP raw `9100`).
2. Buka Panel Uji Meja di **`http://127.0.0.1:3001`**.
3. Pilih mode **LAN TCP 9100**.
4. Isi:
   - **IP Printer**: `192.168.1.200` (sesuaikan dengan IP printer Anda).
   - **Port**: `9100`.
5. Klik **Simpan Mode Printer**.
   - Alternatif manual: ubah `hardware-bridge/config.json`:
     ```json
     {
       "printerMode": "lan",
       "lanPrinterHost": "192.168.1.200",
       "lanPrinterPort": 9100
     }
     ```
     lalu restart `start-bridge.bat`.
6. Klik **Tes Cetak Karcis (QR 6 Digit)** untuk memverifikasi hasil cetak dan auto-cutter.

---

## 5. Pengaturan Auto-Start Windows (Operasional Loket 24/7)

### Opsi A — Startup Folder (`shell:startup`) [Paling Mudah]

1. Tekan **`Win + R`**, ketik `shell:startup`, lalu tekan **Enter**.
2. Klik kanan **`hardware-bridge\start-bridge.bat`** → **Show more options** → **Create shortcut** (atau **Send to → Desktop (create shortcut)**).
3. Pindahkan file shortcut tersebut ke folder `Startup` yang terbuka.
4. (Opsional) Klik kanan shortcut → **Properties** → ubah **Run** menjadi **Minimized** agar jendela CMD tidak mengganggu operator kasir.

### Opsi B — Windows Task Scheduler [Disarankan untuk Auto-Restart]

1. Buka **Task Scheduler** → klik **Create Task...**
2. Tab **General**:
   - Name: `NOMOR-PARKIR Hardware Bridge`
   - Centang **Run with highest privileges** (jika diperlukan akses port serial tertentu).
3. Tab **Triggers** → **New...**:
   - Begin the task: **At log on** (atau **At startup** jika menggunakan akun lokal tanpa login interaktif).
4. Tab **Actions** → **New...**:
   - Action: **Start a program**
   - Program/script: `C:\NOMOR-PARKIR\hardware-bridge\start-bridge.bat` (sesuaikan path instalasi Anda)
   - Start in: `C:\NOMOR-PARKIR\hardware-bridge`
5. Tab **Settings**:
   - Centang **If the task fails, restart every:** `1 minute` (Attempt to restart up to: `3` times / sesuai kebutuhan).
   - Hapus centang **Stop the task if it runs longer than: 3 days**.
6. Klik **OK** untuk menyimpan.

---

## 6. Daftar Endpoint REST & WebSocket

Base URL lokal: **`http://127.0.0.1:3001`** | WebSocket: **`ws://127.0.0.1:3001`**

| Metode / Kanal | Endpoint | Fungsi |
|---|---|---|
| `GET` | `/` | Menampilkan Panel Uji Meja (`public/index.html`) |
| `GET` | `/api/status` | Status bridge, jumlah klien WS, uptime, Arduino, dan printer aktif |
| `GET` | `/api/printers/usb` | Daftar printer Windows terpasang (`Get-Printer`) |
| `POST` | `/api/config/printer` | Validasi & simpan `printerMode` (`usb` / `lan` / `simulator`), USB/LAN ke `config.json`, lalu broadcast `STATUS` |
| `POST` | `/api/entry/print-and-open` | **Fail-Safe**: cetak karcis dulu; jika gagal kembalikan HTTP `502` tanpa `OPEN_ENTRY`. Hanya kirim `OPEN_ENTRY` setelah cetak sukses |
| `POST` | `/api/printer/test` | Cetak karcis uji `#119999` (QR 6 digit) tanpa memicu relay Arduino |
| `POST` | `/api/gate/open-entry` (alias `/open-entry`) | Kirim perintah `OPEN_ENTRY` (CH1) ke Arduino |
| `POST` | `/api/gate/open-exit` (alias `/open-exit`) | Kirim perintah `OPEN_EXIT` (CH2) ke Arduino |
| `WS` | `ws://127.0.0.1:3001` | Menerima event real-time `STATUS` dan `ENTRY_PRESSED` |

---

## 7. Pengujian Otomatis (Untuk Teknisi / Developer)

Jalankan di dalam folder `hardware-bridge/`:

```powershell
npm test
```

Suite uji `test/bridge.test.js` memverifikasi builder ESC/POS (Hero Block, QR 6 digit, feed, auto-cutter, passthrough Base64), pengiriman TCP ke Simulator, skenario Fail-Safe HTTP `502` (portal tidak terbuka saat printer/simulator mati), skenario sukses cetak+buka, alias gate, persistensi `/api/config/printer`, header CORS/PNA, `/api/status`, dan `/api/printers/usb` menggunakan file konfigurasi sementara sehingga `config.json` asli tidak berubah.

---

## 8. Troubleshooting Singkat

- **Port COM Arduino berubah setelah cabut-pasang USB**: `autoDetectArduino: true` di `config.json` otomatis memindai chip USB-Serial Arduino (FTDI/CH340/CP210x/Arduino). Jika ada lebih dari satu perangkat serial, cek port di **Device Manager → Ports (COM & LPT)** lalu perbarui `arduinoPort`.
- **Printer USB tidak mencetak / status Offline**: pastikan printer muncul di dropdown Panel Uji Meja, status tidak *Paused*/*Offline* di Windows Print Queue, kertas thermal terpasang benar, dan nama printer sudah disimpan dengan **Simpan Mode Printer**.
- **Error `ECONNREFUSED` di mode Simulator / LAN**: untuk Simulator pastikan `start-simulator.bat` sedang berjalan; untuk LAN pastikan IP & port `9100` benar dan PC loket bisa `ping <IP printer>`.
- **Browser memblokir akses ke `127.0.0.1:3001` dari Cloudflare Pages**: pastikan browser yang digunakan mendukung Private Network Access (Chrome/Edge terbaru) dan URL aplikasi menggunakan `https://nomor-parkir.pages.dev` (atau subdomain preview `.nomor-parkir.pages.dev`).
- **Port `3001` atau `9100` sudah dipakai proses lain**: tutup jendela `start-bridge.bat` / `start-simulator.bat` lama sebelum membuka yang baru, atau ubah `bridgePort` / `simulatorPort` di `config.json`.
