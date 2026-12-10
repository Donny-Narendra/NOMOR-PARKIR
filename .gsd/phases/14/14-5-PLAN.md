---
phase: 14
plan: 5
wave: 4
depends_on: ["14.4"]
files_modified:
  - src/pages/DispenserKioskPage.tsx
  - src/App.tsx
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Ketika perangkat berada dalam Mode Dispenser (atau diakses di path /dispenser), layar penuh Kiosk Dispenser tampil bersih tanpa sidebar/navigasi normal dan menyediakan jalan keluar tersembunyi ke Pengaturan via 3x klik pojok kanan atas atau shortcut Ctrl+Shift+S."
    - "Auto-Open Shift Dispenser (Unattended) otomatis membuka shift dengan kas awal Rp 0 saat belum ada shift OPEN (baik via POST /api/shifts/open online dengan penanganan 409 Conflict, maupun offline UUID shift + sync_queue SHIFT_OPEN)."
    - "Input multi-sumber mendukung Sentuh Layar, Keyboard (Enter / Spasi), dan USB Arcade Encoder (Gamepad API via requestAnimationFrame) dengan Release-Required Lock (menahan Enter 3 detik hanya mencetak tepat 1 karcis hingga dilepas penuh) + Cooldown visual 2–10 detik."
    - "Screen Wake Lock aktif saat Kiosk berjalan (re-acquire pada visibilitychange), Audio Feedback berbunyi + speechSynthesis ID saat cetak sukses, nada error panjang + pesan merah mencolok saat cetak gagal, dan Paper Roll Counter berkurang 1 setiap cetak berhasil (dengan peringatan Amber/Merah saat sisa < 10%)."
    - "Zero API polling saat layar Kiosk Dispenser diam 60+ detik, dan seluruh alur Mode Petugas lama berjalan 100% tanpa regresi."
  artifacts:
    - "src/pages/DispenserKioskPage.tsx"
    - "src/App.tsx"
  key_links:
    - "DispenserKioskPage.tsx memanggil POST /api/parking/entry (entry_source: 'DISPENSER'), fallback Dexie offlineDb.local_parked + sync_queue, printParkingTicket (QR 6 digit + format Opsi A/B), incrementPaperRollUsed(), dan kioskAudio.ts."
    - "src/App.tsx membaca loadDispenserConfig() & pathname /dispenser untuk mengarahkan ke DispenserKioskPage atau kembali ke AppShell + SettingsPage."
---

# Plan 14.5: Halaman Kiosk Dispenser (`/dispenser`), Auto-Open Shift, Input Safeguards & Integrasi Routing

<objective>
Mengimplementasikan halaman layar penuh Kiosk Dispenser (`src/pages/DispenserKioskPage.tsx`) lengkap dengan Auto-Open Shift `Rp 0` (online & offline UUID), Dark Idle Mode, tombol sentuh raksasa, Gamepad API + Keyboard + Touch input dengan Release-Required Lock & Cooldown visual, Audio Feedback, Screen Wake Lock, dan penghitung sisa kertas, lalu mengintegrasikan routing otomatisnya di `src/App.tsx` tanpa mengganggu alur Mode Petugas.

Purpose: Menyelesaikan end-to-end Hybrid Entry System sehingga mesin dispenser (PC Mini / Tablet Android + Printer Thermal + Tombol Arcade USB) siap beroperasi mandiri tanpa pengawasan, hemat kuota Cloudflare D1 (0 polling), dan aman terhadap spam tekan/tahan tombol.
Output: Halaman `src/pages/DispenserKioskPage.tsx` terhubung ke `src/App.tsx`, lulus `npm run typecheck`, `npm run typecheck:functions`, `npm run build`, dan seluruh kriteria verifikasi `/verify`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `src/App.tsx`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `src/lib/printer.ts`
- `src/lib/vehicleCache.ts`
- `src/db/offlineDb.ts`
- `src/utils/devicePrefix.ts`
- `src/utils/dispenserConfig.ts`
- `src/utils/kioskAudio.ts`
- `src/utils/qrCodeSvg.ts`
- `src/pages/SettingsPage.tsx`
</context>

<tasks>

<task type="auto">
  <name>Bangun halaman layar penuh DispenserKioskPage.tsx dengan Auto-Open Shift & Dark Idle UI</name>
  <files>
    src/pages/DispenserKioskPage.tsx
  </files>
  <action>
    Buat `src/pages/DispenserKioskPage.tsx` (strict TypeScript, 0 `any`, tanpa `setInterval` API polling!):

    Props:
    ```ts
    interface DispenserKioskPageProps {
      user: UserPublic;
      activeShift: ShiftRecord | null;
      isOnline: boolean;
      pendingSyncCount: number;
      onActiveShiftChange: (shift: ShiftRecord | null) => void;
      onQueueChanged: () => Promise<void>;
      onExitToSettings: () => void;
    }
    ```

    1. **Auto-Open Shift Dispenser (Unattended, Kas Awal `Rp 0`)**:
       - Sediakan fungsi `ensureActiveShift(): Promise<ShiftRecord>` (dipanggil 1x saat mount jika `activeShift === null`, dan dipanggil ulang secara aman sebelum cetak jika `activeShift` masih `null`, pakai ref guard `openingShiftPromiseRef` agar tidak pernah double-open):
         - Jika `activeShift` sudah ada dan `status === 'OPEN'`, langsung return.
         - Cek cache `offlineDb.local_active_shift.get('current')` terlebih dahulu jika offline.
         - Jika online (`navigator.onLine`): panggil `api.shifts.open({ opening_cash: 0 })`. Jika server membalas `409 Conflict` dengan `err.activeShift` (shift sudah OPEN), langsung gunakan `err.activeShift`! Simpan ke `offlineDb.local_active_shift` dan panggil `onActiveShiftChange`.
         - Jika offline (atau network error bukan `ApiClientError`): buat shift offline dengan `id: crypto.randomUUID()`, `opening_cash: 0`, `status: 'OPEN'`, simpan ke `offlineDb.local_active_shift`, enqueue `SHIFT_OPEN` ke `offlineDb.sync_queue`, panggil `onQueueChanged()` dan `onActiveShiftChange`.

    2. **Data Awal Minimal (Zero API Polling)**:
       - Saat mount (1x saja, TANPA `setInterval` API!):
         - Muat `config` dari `loadDispenserConfig()` dan dengarkan event `'nomor-parkir:dispenser-config-changed'`.
         - Muat daftar kendaraan aktif dari `getCachedActiveVehicles()` (untuk menampilkan nama jalur Opsi B, misal `"KHUSUS MOTOR"`).
         - Muat `lostTicketFine` dari `loadCachedLostTicketFine()`, lalu jika `navigator.onLine`, lakukan 1x `api.settings.get()` untuk menyegarkan nilai denda hilang & menyimpannya ke cache lokal.

    3. **Layar Penuh Dark Idle & Touch-Friendly (High Contrast)**:
       - Tema latar: jika `config.darkIdleMode` aktif -> `bg-[#020617] text-[#F8FAFC]` (OLED/LCD hemat daya & rendah panas); jika nonaktif -> `bg-[#F8FAFC] text-[#0F172A]` kontras tinggi.
       - **Sudut Indikator Minimalis (Top Bar Ringan)**:
         - Kiri: Nama venue (`loadPrinterConfig().venueName`), badge status jaringan (`Online` hijau / `Offline` amber + jumlah antrean bila `> 0`), serta nomor karcis terakhir dalam `font-mono-tabular` (misal `Terakhir: 110004`).
         - Kanan: Badge peringatan sisa kertas **Amber** (`5%–10%`) atau **Merah** (`< 5%` / `0`) apabila `isPaperRollLow(config)` bernilai `true` (menampilkan `Sisa Kertas: X/Y`), plus area **hotspot keluar tersembunyi** di pojok kanan atas (`title=""`, ikon gear super redup/transparan atau area tap `48x48px`) yang membuka Pengaturan setelah **3x klik/tap dalam 2 detik** (`onExitToSettings()`).
       - **Tombol Sentuh Super Besar di Tengah Layar**:
         - Ukuran dominan responsif (`w-full max-w-2xl min-h-[260px] sm:min-h-[320px] rounded-3xl`), label utama super jelas **"TEKAN UNTUK AMBIL KARCIS"**.
         - Jika Opsi B (`laneMode === 'OPTION_B_LOCKED'` & kendaraan ditemukan): tampilkan pil jalur kontras tinggi di atas teks utama, misal **`KHUSUS MOTOR`** (atau `KHUSUS ${vehicle.name.toUpperCase()}`).
         - Jika Opsi A: tampilkan sub-teks ringkas `Jalur Umum • Tarif ditentukan di pintu keluar`.
         - Saat sedang mencetak: tampilkan status `"MENCETAK KARCIS..."` + nomor karcis 6 digit dalam `font-mono-tabular`.
         - Saat dalam masa **Cooldown**: tampilkan hitung mundur visual besar (`"SIAP DALAM X DETIK..."`) dengan progress bar dan tombol dalam keadaan nonaktif visual agar anti-spam jelas terlihat oleh pengunjung.
         - Jika terjadi error cetak (misal WebUSB terputus): tampilkan banner/kartu error merah mencolok di layar berisi pesan error jelas + instruksi panggil petugas.

    AVOID: Menambahkan `setInterval` yang memanggil `api.*` atau `fetch()`. Satu-satunya timer UI yang diizinkan adalah countdown cooldown lokal (`100ms`/`250ms` HANYA saat cooldown aktif, dan langsung `clearInterval` begitu cooldown selesai = 0 timer aktif saat idle!).
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    Layar Kiosk Dispenser (Dark Idle/Light, Auto-Open Shift `Rp 0`, hotspot 3x klik, indikator jaringan/karcis terakhir/sisa kertas `< 10%`) terbangun bersih di `DispenserKioskPage.tsx`.
  </done>
</task>

<task type="auto">
  <name>Implementasikan Input Multi-Sumber, Release-Required Lock, Wake Lock, Audio & Alur Cetak Hybrid</name>
  <files>
    src/pages/DispenserKioskPage.tsx
  </files>
  <action>
    Lengkapi logika operasional & proteksi perangkat keras di `src/pages/DispenserKioskPage.tsx`:

    1. **Screen Wake Lock API**:
       - Definisikan tipe lokal ketat untuk `WakeLockSentinel` (tanpa `any`).
       - Saat mount, panggil `navigator.wakeLock?.request('screen')` secara aman di dalam `try/catch`.
       - Dengarkan event `document.addEventListener('visibilitychange', ...)`: bila `document.visibilityState === 'visible'`, minta ulang wake lock (`re-acquire`).
       - Saat unmount, panggil `sentinel.release()` dan hapus listener.

    2. **Input Multi-Sumber + Release-Required Lock + Shortcut Keluar `Ctrl+Shift+S`**:
       - Simpan ref state sinkron (agar tidak terpengaruh stale closure saat tombol ditekan cepat/ditahan):
         - `isProcessingRef = useRef(false)`
         - `cooldownUntilRef = useRef(0)`
         - `keyboardHeldRef = useRef(false)`
         - `gamepadWasPressedRef = useRef(false)`
       - **Keyboard Listener (`keydown` & `keyup` di `window`)**:
         - Jika `(e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's'`: `e.preventDefault()`, panggil `onExitToSettings()`, return.
         - Untuk `e.key === 'Enter' || e.code === 'Space' || e.key === ' '`:
           - `e.preventDefault()`.
           - Jika `e.repeat` ATAU `keyboardHeldRef.current === true`: **ABAIKAN**!
           - Set `keyboardHeldRef.current = true` lalu panggil `triggerDispenserPrint()`.
         - Pada `keyup` untuk `Enter` atau `Space`: set `keyboardHeldRef.current = false` (tombol wajib dilepas penuh sebelum penekanan berikutnya diizinkan!).
       - **Gamepad API (`navigator.getGamepads()` via `requestAnimationFrame` ringan)**:
         - Jalankan loop `requestAnimationFrame` selama `DispenserKioskPage` aktif (dan `cancelAnimationFrame` saat unmount).
         - Cek apakah ada tombol (`button.pressed`) aktif pada gamepad manapun.
         - Jika `anyPressed && !gamepadWasPressedRef.current`: set `gamepadWasPressedRef.current = true` dan panggil `triggerDispenserPrint()`.
         - Jika `!anyPressed`: set `gamepadWasPressedRef.current = false` (Release-Required Lock untuk tombol arcade USB!).
       - **Sentuh Layar / Klik Tombol Utama**:
         - `onClick` pada tombol utama memanggil `triggerDispenserPrint()` (diblokir otomatis bila `isProcessingRef.current` atau `Date.now() < cooldownUntilRef.current`).

    3. **Alur `triggerDispenserPrint()` (Hybrid Online + Offline-First + Audio + Paper Counter)**:
       - Guard awal: jika `isProcessingRef.current` atau `Date.now() < cooldownUntilRef.current`, langsung return (0 request, 0 print).
       - Set `isProcessingRef.current = true`, bersihkan error sebelumnya.
       - Pastikan shift aktif lewat `const shift = await ensureActiveShift()`.
       - Tentukan konfigurasi jalur saat ini:
         - `isOptionB = config.laneMode === 'OPTION_B_LOCKED' && lockedVehicle !== null`
         - `vehicleTypeId = isOptionB ? lockedVehicle.id : null`
         - `vehicleName = isOptionB ? lockedVehicle.name : null`
         - `amount = isOptionB ? lockedVehicle.flat_rate : 0`
       - **Catat Transaksi Hybrid**:
         - Jika `navigator.onLine`: coba `api.parking.entry({ id: crypto.randomUUID(), entry_source: 'DISPENSER', plate_number: null, vehicle_type_id: vehicleTypeId, device_prefix: getOrCreateDevicePrefix() })`, lalu `syncLocalDailySequence(transaction.ticket_number)` dan simpan ke `offlineDb.local_parked.put(transaction)`.
         - Jika offline atau terjadi error jaringan (bukan `ApiClientError` 4xx): buat transaksi lokal dengan `id: crypto.randomUUID()`, `ticket_number: getNextDailyTicketNumber()`, `entry_source: 'DISPENSER'`, `plate_number: null`, `vehicle_type_id: vehicleTypeId`, `vehicle_name: vehicleName`, `flat_rate: amount`, `amount`, `entry_shift_id: shift.id`, simpan ke `offlineDb.local_parked.put(offlineTx)` dan enqueue `PARKING_ENTRY` ke `offlineDb.sync_queue` (`entry_source: 'DISPENSER'`, `plate_number: null`, `vehicle_type_id: vehicleTypeId`), lalu panggil `onQueueChanged()`.
       - **Cetak Karcis + QR 6 Digit**:
         - Format waktu masuk menggunakan `formatEntryDateTimeWib2DigitYear(tx.entry_time)` (`DD/MM/YY HH.mm WIB`).
         - Panggil `printParkingTicket({ ticketNumber: tx.ticket_number, plateNumber: null, vehicleName, entryTimeFormatted, amount, receiptType: 'ENTRY', entrySource: 'DISPENSER', isGeneralDispenser: !isOptionB, lostTicketFine })`.
         - Jika `printResult.ok`:
           - Panggil `speakTicketPrintedPrompt(config.audioEnabled)` (bip konfirmasi + suara Bahasa Indonesia *"Karcis sedang dicetak, silakan diambil"*).
           - Perbarui sisa kertas lokal via `const updatedCfg = incrementPaperRollUsed(1); setConfig(updatedCfg);`.
           - Simpan `lastTicketNumber = tx.ticket_number`.
         - Jika `!printResult.ok`:
           - Panggil `playErrorBeep()` (nada peringatan panjang berbeda).
           - Tampilkan pesan error cetak mencolok di layar (`printResult.message`).
       - **Cooldown Anti-Spam**:
         - Mulai cooldown visual selama `config.cooldownSeconds` detik (`cooldownUntilRef.current = Date.now() + config.cooldownSeconds * 1000`), tampilkan hitung mundur `Math.ceil((cooldownUntilRef.current - Date.now()) / 1000)` hingga `0`, lalu hentikan interval countdown segera saat mencapai `0`.
       - Selalu reset `isProcessingRef.current = false` di blok `finally`.

    AVOID: Menggunakan `setInterval` global yang tetap hidup saat idle (karena di verifikasi 60 detik layar diam tidak boleh ada background loop jaringan dan hemat CPU). Timer countdown hanya hidup selama 2–10 detik pasca cetak lalu langsung dibersihkan.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `DispenserKioskPage.tsx` memiliki Wake Lock + `visibilitychange`, input Touch/Keyboard/Gamepad dengan Release-Required Lock, cooldown visual, AudioContext + `speechSynthesis`, error beep, dan decrement Paper Roll Counter.
  </done>
</task>

<task type="auto">
  <name>Integrasikan routing Kiosk Dispenser (/dispenser & mode otomatis) di src/App.tsx</name>
  <files>
    src/App.tsx
  </files>
  <action>
    Perbarui `src/App.tsx` dengan menjaga 100% kompatibilitas Mode Petugas lama:
    1. Import `DispenserKioskPage` dari `'./pages/DispenserKioskPage'` dan `loadDispenserConfig` dari `'./utils/dispenserConfig'`.
    2. Tambahkan state di `AuthenticatedWorkspace`:
       - `dispenserConfig` diinisialisasi dari `loadDispenserConfig()`.
       - `isKioskScreenActive`: `true` jika `window.location.pathname === '/dispenser'` ATAU `dispenserConfig.deviceMode === 'DISPENSER'`.
       - `settingsInitialTab`: `'vehicles' | 'users' | 'printer' | 'dispenser'` (default `'vehicles'`).
    3. Sinkronkan `window.history.replaceState` secara ringan saat masuk/keluar layar Kiosk (opsional: bila masuk Kiosk via tombol, ubah pathname ke `/dispenser`; bila keluar ke Pengaturan via `Ctrl+Shift+S` / 3x klik pojok, set `isKioskScreenActive = false`, `settingsInitialTab = 'dispenser'`, `activeNav = 'settings'`, dan kembalikan pathname ke `/` agar refresh tidak menjebak admin yang sedang mengubah pengaturan).
    4. Jika `user` sudah login dan `isKioskScreenActive` bernilai `true`:
       - Render `<DispenserKioskPage ... />` secara langsung **tanpa** `AppShell` (sidebar, header, dan bottom nav tersembunyi penuh).
       - Tetap tampilkan banner re-auth ringan di atas Kiosk bila `needsReauth` aktif agar antrean sinkronisasi offline tetap aman.
    5. Di dalam `AppShell` saat `activeNav === 'settings'`:
       - Teruskan `initialTab={settingsInitialTab}`, `onDispenserConfigChanged={(cfg) => setDispenserConfig(cfg)}`, dan `onOpenDispenserKiosk={() => { setIsKioskScreenActive(true); window.history.replaceState(window.history.state, '', '/dispenser'); }}` ke `<SettingsPage />`.
       - Jika `dispenserConfig.deviceMode === 'DISPENSER'` dan user sedang di dalam `AppShell` (sedang melihat Pengaturan), sediakan juga banner/tombol singkat untuk kembali ke Layar Kiosk Dispenser.
    6. Pastikan ketika `dispenserConfig.deviceMode === 'STAFF'` dan URL bukan `/dispenser`, seluruh navigasi `pos`, `shifts`, `reports`, `settings`, `needsReauth`, dan `offlineSync` berjalan 100% identik seperti sebelum Phase 14.

    AVOID: Memutus `useOfflineSync` saat layar Kiosk aktif (biarkan `useOfflineSync` tetap berjalan berbasis event `online` + `onQueueChanged` agar tiket dispenser offline otomatis tersinkronisasi saat jaringan pulih, tanpa polling).
  </action>
  <verify>
    npm run typecheck
    npm run typecheck:functions
    npm run build
  </verify>
  <done>
    Routing `/dispenser` dan mode otomatis `DISPENSER` terintegrasi rapi di `src/App.tsx`; `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` seluruhnya lulus (exit code 0).
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` exit code 0 (0 tipe `any`)
- [ ] `npm run test:printer` seluruh test PASS
- [ ] Uji Kiosk Dispenser di browser (`wrangler pages dev dist` atau `vite preview`):
  - Mode Dispenser aktif -> layar penuh tampil tanpa sidebar/navbar, tombol besar `"TEKAN UNTUK AMBIL KARCIS"` muncul
  - Tahan tombol `Enter` selama 3 detik -> hanya 1 karcis tercetak, cooldown berjalan, penghitung kertas berkurang 1
  - Diamkan layar 60 detik sambil memantau Network tab -> 0 request API polling
  - Tekan `Ctrl+Shift+S` atau klik pojok kanan atas 3x -> kembali ke Pengaturan (Tab Mode Dispenser & Perangkat)
  - Kembalikan ke Mode Petugas -> Pos Parkir manual & shortcut `1-4`/`Enter`/`F2` berjalan normal tanpa regresi
</verification>

<success_criteria>
- [ ] All 3 tasks verified
- [ ] All must-haves confirmed
- [ ] Ready for `/verify 14`
</success_criteria>
