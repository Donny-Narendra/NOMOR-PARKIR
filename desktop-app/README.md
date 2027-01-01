# NOMOR-PARKIR Desktop (Electron All-in-One)

Aplikasi desktop Windows All-in-One untuk pos parkir **NOMOR-PARKIR**. Membungkus aplikasi web Cloudflare Pages (`https://nomor-parkir.pages.dev`) bersama **Local Hardware Bridge** (`127.0.0.1:3001`) di dalam Electron Main Process tanpa jendela terminal CMD/PowerShell.

## Fitur Utama
- **Embedded Hardware Bridge**: Menjalankan server HTTP/WS lokal (`127.0.0.1:3001`), printer thermal USB (`winspool.drv` tanpa Zadig) / LAN TCP 9100 / Simulator, serta kontrol serial Arduino Nano di latar belakang tanpa jendela terminal.
- **Single-Origin Offline Cold-Boot**: Cache persisten berbasis disk di `%APPDATA%\NOMOR-PARKIR Desktop\origin-cache\` untuk dokumen HTML dan aset statis di bawah origin `https://nomor-parkir.pages.dev` (bypass penuh untuk `/api/*`), sehingga `IndexedDB` (`offline_users`, `sync_queue`, transaksi offline) tetap utuh meski PC baru menyala tanpa internet.
- **Minimize to System Tray & Anti-Throttling**: Menutup jendela (tombol `X`) hanya menyembunyikan aplikasi ke System Tray. Tombol arcade fisik (`ENTRY_PRESSED`) tetap mencetak karcis & membuka portal masuk (`OPEN_ENTRY`) secara real-time di latar belakang.
- **Ikon Tray Dinamis & Tombol Darurat Arduino**:
  - Hijau: Bridge aktif & Arduino terhubung (`COMx`).
  - Oranye/Kuning: Bridge aktif, Arduino terputus / menyambung ulang.
  - Merah: Bridge error.
  - Klik kanan tray -> **Restart Koneksi Arduino** untuk menutup paksa handle COM yang hang, jeda 1,5 detik, lalu menyambung ulang otomatis.
- **Proteksi PIN Supervisor (Offline)**:
  - **PIN Default Awal:** `123456`
  - PIN disimpan lokal dalam bentuk hash `SHA-256 + salt` di `%APPDATA%\NOMOR-PARKIR Desktop\config.json`.
  - Ubah PIN kapan saja melalui klik kanan tray -> **Pengaturan Lokal & PIN**.

## Instalasi & Build Installer `.exe` (Tanpa Python / Visual Studio Build Tools)

```powershell
cd desktop-app
npm install
npm test
npm run dist
```

Hasil build:
- Installer NSIS 1 file: `desktop-app/dist/NOMOR-PARKIR Desktop Setup 1.0.0.exe`
- Konfigurasi & cache lokal tersimpan di `%APPDATA%\NOMOR-PARKIR Desktop\` (tidak terhapus saat pembaruan manual versi baru).
