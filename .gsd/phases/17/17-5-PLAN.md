---
phase: 17
plan: 5
wave: 4
depends_on:
  - 17-1
  - 17-3
  - 17-4
files_modified:
  - src/App.tsx
  - src/components/EmergencyGateModal.tsx
  - src/pages/PosWorkspacePage.tsx
  - src/pages/DispenserKioskPage.tsx
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Saat mode AUTO_GATE_BRIDGE aktif dan WebSocket menerima ENTRY_PRESSED: sistem mengecek shift OPEN (jika belum buka shift tampilkan peringatan suara/toast & JANGAN buka portal), menerapkan in-flight lock + cooldown, memanggil printAndOpenEntry() DULU sebelum menyimpan PARKED (online ke POST /api/parking/entry atau offline ke Dexie.js sync_queue), memperbarui daftar SEDANG PARKIR secara senyap tanpa mencuri fokus kasir, dan tidak meninggalkan karcis menggantung bila Bridge gagal/502/timeout"
    - "Saat mode AUTO_GATE_BRIDGE aktif dan ada shift OPEN, konfirmasi native browser (beforeunload) aktif untuk mencegah tab tertutup/reload tidak sengaja"
    - "Pada Workspace Pos Parkir Mode 3 (AUTO_GATE_BRIDGE), Panel Kendaraan Keluar & Pembayaran menjadi fokus utama layar, sisi kiri menampilkan Panel Status Pintu Masuk Otomatis + tombol Buka Portal Darurat CH1/CH2 yang wajib alasan dan tercatat ke exception_audit_logs (online & offline)"
    - "Kotak pencarian/scan F2 otomatis fokus saat halaman dibuka dan kembali fokus setelah transaksi selesai; mengetik/scan 6 digit langsung membuka Panel Detail & Pembayaran; seluruh jenis kendaraan aktif dari Master Tarif (shortcut 1-9) tampil sebagai kartu tombol besar"
    - "Tombol utama 'Sudah Dibayar & Buka Portal Keluar [Enter]' menyimpan transaksi COMPLETED (online/offline) lalu langsung memanggil openExitGate() (CH2), dan jika Bridge gagal menampilkan peringatan Manual Override sementara pembayaran tetap dianggap lunas"
    - "Seluruh mode lama (Mode 1 STAFF, Mode 2 DISPENSER, WebUSB, Bluetooth, Browser Print, RawBT) tetap berfungsi tanpa regresi; npm run typecheck, npm run typecheck:functions, npm run build, npm run test:printer, dan hardware-bridge npm test seluruhnya lulus"
  artifacts:
    - "src/components/EmergencyGateModal.tsx menangani Buka Portal Darurat CH1/CH2 dengan alasan wajib + audit GATE_OVERRIDE"
    - "src/App.tsx menangani background ENTRY_PRESSED fail-safe, toast notifikasi non-blocking, dan beforeunload guard"
    - "src/pages/PosWorkspacePage.tsx menyediakan layout optimal 1 PC Loket Mode 3, seluruh jenis kendaraan 1-9, auto-fokus F2, dan CH2 otomatis"
    - "src/pages/DispenserKioskPage.tsx kompatibel penuh dengan PrinterPrintMode 'HARDWARE_BRIDGE'"
  key_links:
    - "src/App.tsx menyiarkan PARKED_LIST_CHANGED_EVENT berisi detail transaksi baru sehingga src/pages/PosWorkspacePage.tsx memperbarui daftar SEDANG PARKIR tanpa mengubah fokus kursor"
    - "src/pages/PosWorkspacePage.tsx memanggil openExitGate() dari src/services/hardwareBridgeClient.ts setelah pembayaran keluar tersimpan dan membuka EmergencyGateModal untuk override darurat CH1/CH2"
---

# Plan 17.5: Alur Pintu Masuk Otomatis (`ENTRY_PRESSED` Fail-Safe), Guard `beforeunload`, & Workspace Pos Keluar Mode 3 (CH2 + Override Darurat)

<objective>
Menyelesaikan integrasi end-to-end **Mode Bisnis 3 (Gerbang Otomatis Terpadu — 1 PC Loket)** dengan mengimplementasikan: (1) alur pintu masuk otomatis di latar belakang (`ENTRY_PRESSED`) yang fail-safe (cetak & buka CH1 dulu sebelum simpan `PARKED`, wajib shift `OPEN`, anti-spam cooldown + in-flight lock, tanpa mencuri fokus kasir) + pengaman `beforeunload` di `src/App.tsx`, (2) modal audit **Buka Portal Darurat CH1 / CH2** (`src/components/EmergencyGateModal.tsx`), dan (3) penyempurnaan `src/pages/PosWorkspacePage.tsx` agar berfokus pada kasir keluar, auto-fokus `F2`, menampilkan seluruh jenis kendaraan aktif (`1`–`9`), dan membuka Portal Keluar (CH2) otomatis pasca pembayaran.

Purpose: Menghadirkan pengalaman operasional 1 PC loket yang cepat, aman dari kebocoran (fail-safe + audit override), anti-bentrok fokus kasir, dan tetap 100% offline-first.
Output: `src/components/EmergencyGateModal.tsx`, pembaruan `src/App.tsx`, `src/pages/PosWorkspacePage.tsx`, dan `src/pages/DispenserKioskPage.tsx`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- src/services/hardwareBridgeClient.ts
- src/lib/printer.ts
- src/utils/dispenserConfig.ts
- src/utils/devicePrefix.ts
- src/utils/kioskAudio.ts
- src/App.tsx
- src/pages/PosWorkspacePage.tsx
- src/pages/DispenserKioskPage.tsx
</context>

<tasks>

<task type="auto">
  <name>Implementasikan alur ENTRY_PRESSED fail-safe, toast non-blocking & guard beforeunload di App.tsx (+ kompatibilitas DispenserKioskPage)</name>
  <files>src/App.tsx, src/pages/DispenserKioskPage.tsx</files>
  <action>
    1. Perbarui `src/App.tsx`:
       - Dengarkan `DISPENSER_CONFIG_CHANGED_EVENT` dan `PRINTER_CONFIG_CHANGED_EVENT` untuk menyinkronkan state `dispenserConfig` dan `bridgeActive` secara instan; panggil `ensureBridgeConnected()` saat `shouldAutoConnectBridge()` bernilai `true` dan `disconnectBridge()` saat `false`.
       - **Pengaman Tutup Browser (`beforeunload`):**
         * Saat `dispenserConfig.deviceMode === 'AUTO_GATE_BRIDGE'` DAN `activeShift?.status === 'OPEN'`, daftarkan `window.addEventListener('beforeunload', handler)` yang memanggil `event.preventDefault(); event.returnValue = '';` (hapus listener saat cleanup/shift tutup/mode berubah).
       - **Alur Pintu Masuk Otomatis (`ENTRY_PRESSED`) di latar belakang untuk Mode 3 (`AUTO_GATE_BRIDGE`):**
         * Saat layar Kiosk Mode 2 aktif (`isKioskScreenActive`), biarkan `DispenserKioskPage` yang menangani.
         * Saat `dispenserConfig.deviceMode === 'AUTO_GATE_BRIDGE'`:
           1. Jika `!dispenserConfig.autoPrintAndOpenEntry`, abaikan event.
           2. Cek syarat wajib `user` & `activeShiftRef.current?.status === 'OPEN'`: bila belum ada shift aktif, JANGAN auto-open shift dan JANGAN buka portal — tampilkan toast peringatan merah/amber *"Buka Shift dulu agar tombol arcade dapat mencetak karcis!"* + `playErrorBeep()`.
           3. Cek kunci in-flight (`bgEntryProcessingRef.current`) & cooldown (`Date.now() < bgEntryCooldownUntilRef.current` berdasarkan `autoGateCooldownSeconds * 1000`).
           4. Bangkitkan calon nomor karcis 6 digit tanpa membakar urutan lokal: `const now = new Date()`, `const ticketNumber = peekNextDailyTicketNumber(now)`, `const txId = crypto.randomUUID()`, `const entryTime = now.toISOString()`, `const entryTimeFormatted = formatEntryDateTimeWib2DigitYear(entryTime)`.
           5. **Fail-Safe Pintu Masuk (Cetak Dulu, Simpan Kemudian):**
              - Panggil `printAndOpenEntry({ ticketNumber, entryTime: entryTimeFormatted, siteName: printerCfg.venueName, footerMessage: printerCfg.footerMessage, barcodeMode: printerCfg.barcodeMode ?? 'qr', lostTicketFine: loadCachedLostTicketFine(), vehicleName: 'Ditentukan di Keluar' })`.
              - **Jika gagal cetak (`!res.ok && !res.printed`, termasuk HTTP `502` / timeout / Bridge mati):**
                * JANGAN simpan `PARKED` ke D1 maupun `Dexie.js` (tidak ada karcis menggantung!).
                * Tampilkan toast alert merah mencolok *"Gagal cetak karcis di printer! Portal masuk tetap tertutup."* + bunyi peringatan panjang (`playErrorBeep()`).
                * Simpan status error terakhir untuk ditampilkan di Panel Status Pintu Masuk Otomatis.
              - **Jika cetak berhasil (`res.ok` HTTP `200` atau `res.printed === true` saat HTTP `503` Arduino putus):**
                * Commit urutan lokal `syncLocalDailySequence(ticketNumber, now)` & `incrementPaperRollUsed(1)`.
                * Simpan transaksi `PARKED` (`entry_source: 'DISPENSER'`, `plate_number: null`, `vehicle_type_id: null`, `ticket_number: ticketNumber`, `entry_time: entryTime`, `id: txId`):
                  - Saat online: panggil `api.parking.entry({ id: txId, ticket_number: ticketNumber, entry_time: entryTime, entry_source: 'DISPENSER', plate_number: null, vehicle_type_id: null, device_prefix: getOrCreateDevicePrefix() })` lalu simpan ke `offlineDb.local_parked.put(transaction)` (fallback otomatis ke antrean offline `Dexie.js` jika jaringan gagal).
                  - Saat offline: simpan ke `offlineDb.local_parked.put(offlineTx)` + `offlineDb.sync_queue.add({ idempotencyKey: 'entry:' + txId, operation: 'PARKING_ENTRY', ... })` + `offlineSync.refreshQueueCount()`.
                * Siarkan `window.dispatchEvent(new CustomEvent(PARKED_LIST_CHANGED_EVENT, { detail: { transaction: savedTx, source: 'auto_gate_bridge' } }))` agar daftar **SEDANG PARKIR** di `PosWorkspacePage` ter-update instan TANPA memindahkan fokus kursor kasir.
                * Perbarui state `lastAutoGateEntry = { ticketNumber: savedTx.ticket_number, entryTime: savedTx.entry_time, gateOpened: res.gateOpened, warning: res.ok ? null : res.message }`.
                * Bila `dispenserConfig.backgroundEntryNotify` aktif: tampilkan toast non-blocking hijau (*"Masuk #[{ticketNumber}] • Karcis tercetak & Portal Masuk dibuka"*) + `playSuccessBeep()` (atau toast amber + `playErrorBeep()` bila `503` karcis tercetak tetapi Arduino gagal buka portal).
         * Render toast mengambang non-blocking (`pointer-events-none` pada kontainer agar tidak mengganggu klik/fokus kasir, tombol tutup `pointer-events-auto`) di pojok kanan atas layar.
       - Teruskan `onOpenHardwareSettings={() => { setSettingsInitialTab('printer'); setActiveNav('settings'); }}` ke `<AppShell />` dan `lastAutoGateEntry` + `lastAutoGateError` ke `<PosWorkspacePage />`.
    2. Perbarui `src/pages/DispenserKioskPage.tsx`: ganti pengecekan `printerCfg.mode === 'local_bridge'` menjadi `printerCfg.mode === 'HARDWARE_BRIDGE'` agar Mode 2 tetap kompatibel penuh.
    AVOID: Menyimpan transaksi ke D1/`Dexie.js` sebelum `printAndOpenEntry()` merespons sukses because kegagalan printer (`502`/timeout) akan meninggalkan karcis `PARKED` hantu yang tidak pernah tercetak.
  </action>
  <verify>npm run typecheck</verify>
  <done>`src/App.tsx` menjalankan `ENTRY_PRESSED` fail-safe tanpa mencuri fokus kasir, mewajibkan shift `OPEN`, mengaktifkan `beforeunload`, dan `DispenserKioskPage.tsx` kompatibel dengan `HARDWARE_BRIDGE`.</done>
</task>

<task type="auto">
  <name>Buat modal EmergencyGateModal.tsx untuk Buka Portal Darurat CH1 / CH2 dengan audit wajib</name>
  <files>src/components/EmergencyGateModal.tsx</files>
  <action>
    Buat `src/components/EmergencyGateModal.tsx` (TypeScript ketat, 0 `any`, selaras Design System NOMOR-PARKIR):
    1. Props:
       - `channel: GateChannel` (`'CH1' | 'CH2'`)
       - `activeShift: ShiftRecord | null`
       - `isOnline: boolean`
       - `onClose: () => void`
       - `onQueueChanged: () => Promise<void>`
       - `onCompleted: (result: { ok: boolean; text: string }) => void`
    2. UI modal responsif (`role="dialog"`, `aria-modal="true"`):
       - Header jelas: **"Buka Portal Darurat Masuk (CH1)"** atau **"Buka Portal Darurat Keluar (CH2)"** dengan peringatan bahwa aksi ini tercatat permanen ke **Log Audit Pengecualian (`exception_audit_logs`)**.
       - Dropdown/radio alasan wajib dari `GATE_OVERRIDE_REASON_OPTIONS`.
       - Textarea catatan tambahan opsional (wajib minimal 3 karakter jika memilih `'Lainnya'`).
       - Tombol aksi **"Konfirmasi & Buka Portal"** (nonaktif sampai alasan valid).
    3. Alur submit:
       - Panggil `channel === 'CH1' ? openEntryGate() : openExitGate()` dari `src/services/hardwareBridgeClient.ts`.
       - Jika gagal menghubungi Bridge: tampilkan pesan error di dalam modal tanpa menutupnya agar kasir mengetahui portal belum terbuka.
       - Jika berhasil membuka portal: catat audit menggunakan `api.audit.logGateOverride({ id: auditId, gate_channel: channel, reason_category, reason_notes, shift_id: activeShift?.id ?? null })` saat online; bila offline atau error jaringan, masukkan operasi `'GATE_OVERRIDE'` ke `offlineDb.sync_queue` dan panggil `onQueueChanged()`.
       - Panggil `onCompleted({ ok: true, text: ... })` lalu `onClose()`.
    AVOID: Memungkinkan pembukaan portal darurat tanpa memilih alasan because setiap manual override wajib diaudit Pengawas/Admin.
  </action>
  <verify>npm run typecheck</verify>
  <done>`src/components/EmergencyGateModal.tsx` memvalidasi alasan wajib, memicu relay CH1/CH2 melalui Bridge, dan mencatat audit `GATE_OVERRIDE` baik saat online maupun offline.</done>
</task>

<task type="auto">
  <name>Sempurnakan PosWorkspacePage.tsx untuk Mode Bisnis 3 (Layout 1 PC Loket, Auto-Fokus F2, Jenis 1–9, & CH2 Otomatis)</name>
  <files>src/pages/PosWorkspacePage.tsx</files>
  <action>
    Perbarui `src/pages/PosWorkspacePage.tsx` dengan menjaga Mode 1 (`STAFF`) 100% bebas regresi:
    1. Tambahkan prop opsional `lastAutoGateEntry?: { ticketNumber: string; entryTime: string; gateOpened: boolean; warning: string | null } | null` dan `lastAutoGateError?: string | null`.
    2. Pantau konfigurasi perangkat (`loadDispenserConfig()` + listener `DISPENSER_CONFIG_CHANGED_EVENT`) -> `const isAutoGateMode = dispenserConfig.deviceMode === 'AUTO_GATE_BRIDGE'`, dan berlangganan `subscribeBridgeStatus` (hanya untuk tampilan Panel Status Pintu Masuk Otomatis saat `isAutoGateMode`).
    3. **Optimalisasi Layout 1 PC Loket (`isAutoGateMode === true`):**
       - Pada Desktop (`lg:`): ubah proporsi menjadi sisi kiri `lg:col-span-4` berisi **Panel Status Pintu Masuk Otomatis** yang ringkas dan sisi kanan `lg:col-span-8` berisi **Panel Kendaraan Keluar & Pembayaran** sebagai fokus utama layar. Pada Mobile/Tablet (`< lg`), set default `mobileTab` ke `'exit'`.
       - Isi **Panel Status Pintu Masuk Otomatis**:
         * Status live Bridge, Tombol Arcade (Arduino COM port), & Printer aktif.
         * Karcis terakhir yang baru dicetak otomatis (nomor 6 digit besar + jam masuk WIB + status Portal Masuk CH1), serta alert merah bila ada `lastAutoGateError`.
         * 2 tombol mencolok: **"Buka Portal Darurat Masuk (CH1)"** dan **"Buka Portal Darurat Keluar (CH2)"** yang membuka `<EmergencyGateModal />`.
         * Toggle lipat opsional *"Input Masuk Manual (Cadangan)"* agar form masuk manual tetap bisa diakses dalam kondisi darurat tanpa memenuhi layar utama.
       - Saat `isAutoGateMode === false` (Mode 1 `STAFF`): pertahankan Split View 5/7 persis seperti sebelumnya tanpa perubahan!
    4. **Anti-Bentrok Fokus & Pembaruan Daftar Senyap:**
       - Perbarui listener `PARKED_LIST_CHANGED_EVENT`: bila `event` adalah `CustomEvent<{ transaction?: ParkingTransaction }>` dengan `detail.transaction`, langsung sisipkan transaksi baru di depan `parkedList` (deduplikasi by `id`) TANPA memanggil `setIsLoadingParked`, TANPA mengubah `selectedExitTx`, dan TANPA memindahkan fokus input kasir!
    5. **Auto-Fokus Kotak Cari/Scan `F2` & USB Barcode Scanner:**
       - Saat `isAutoGateMode === true`, fokuskan `searchInputRef` (`#searchExitInput`) saat mount (dan nonaktifkan `autoFocus` pada `#entry-plate-input`).
       - Setiap kali pembayaran keluar selesai (atau klaim offline / karcis hilang selesai / modal darurat tutup) di `isAutoGateMode`, bersihkan `searchQuery`, bersihkan `selectedExitTx` (`null`), dan panggil `window.requestAnimationFrame(() => searchInputRef.current?.focus())`.
       - Pastikan saat kasir mengetik 6 digit atau scan via USB Barcode/QR Scanner (`Enter`), transaksi langsung terpilih dan Panel Detail & Pembayaran terbuka tanpa klik tabel; jika 6 digit belum ada di daftar, tetap tampilkan jalur cepat *Proses Karcis Dispenser Manual* (`OfflineClaimModal`).
    6. **Seluruh Jenis Kendaraan Aktif dari Master Tarif (`1`–`9`):**
       - Pada Panel Pembayaran Keluar (baik Dispenser Opsi A `vehicle_type_id === null` maupun saat klik **Ubah Jenis**), tampilkan SELURUH `vehicles` aktif (hapus batas `.slice(0, 4)`), lengkap dengan label shortcut `[1]`–`[9]` dan tarifnya (Motor, Mobil, Hiace/Elf, Bus Wisata, dsb.). Pastikan shortcut keyboard `1`–`9` memilih kendaraan yang sesuai!
    7. **Tombol Konfirmasi & Buka Portal Keluar Otomatis (CH2):**
       - Saat `isAutoGateMode && dispenserConfig.autoOpenExitGate`: label tombol utama adalah **"Sudah Dibayar & Buka Portal Keluar [Enter]"** (nonaktif sampai jenis kendaraan dipilih & alasan VIP/downgrade valid).
       - Izinkan shortcut `Enter` (selain `Ctrl+Enter`) untuk menyelesaikan pembayaran saat `isAutoGateMode` dan karcis sudah dipilih + valid (ketika fokus tidak berada di `#searchExitInput`, `#entry-plate-input`, `SELECT`, `TEXTAREA`, atau input teks alasan).
       - Setelah simpan transaksi `COMPLETED` (online `api.parking.exit`, `exitOfflineClaim`, `lostTicket`, maupun offline `Dexie.js`) sukses: jika `(isAutoGateMode && dispenserConfig.autoOpenExitGate) || (!isAutoGateMode && shouldAutoConnectBridge())`, panggil `const gateRes = await openExitGate()`.
       - Jika `!gateRes.ok`: transaksi TETAP lunas, tampilkan notifikasi peringatan mencolok *"Pembayaran tersimpan, namun gagal mengirim sinyal buka portal — gunakan tombol Manual Override."* (disertai tombol cepat untuk membuka `EmergencyGateModal` CH2).
    AVOID: Memindahkan fokus ke luar kotak `F2` saat karcis masuk latar belakang diterima, atau membatalkan transaksi yang sudah `COMPLETED` hanya karena sinyal relay CH2 gagal.
  </action>
  <verify>npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck:functions; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test:printer; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Push-Location hardware-bridge; npm test; $hc = $LASTEXITCODE; Pop-Location; if ($hc -ne 0) { exit $hc }</verify>
  <done>Seluruh verifikasi otomatis (`typecheck`, `typecheck:functions`, `build`, `test:printer`, dan `hardware-bridge npm test`) lulus 0 error; Mode 3 bekerja end-to-end dengan fokus kasir terjaga, CH2 terbuka otomatis, override darurat tercatat ke audit, dan Mode 1/2 bebas regresi.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus tanpa error (0 tipe `any`)
- [ ] `npm run test:printer` dan `hardware-bridge/ npm test` lulus 100%
- [ ] Alur `ENTRY_PRESSED` di `App.tsx` menegakkan fail-safe cetak-baru-simpan, wajib shift `OPEN`, cooldown, dan tidak mencuri fokus kasir
- [ ] Guard `beforeunload` aktif saat `AUTO_GATE_BRIDGE` & shift `OPEN`
- [ ] `PosWorkspacePage.tsx` Mode 3 menampilkan Panel Status Masuk + tombol darurat CH1/CH2 (`EmergencyGateModal`), fokus `F2`, seluruh jenis kendaraan `1`–`9`, dan tombol **Sudah Dibayar & Buka Portal Keluar [Enter]** -> CH2 otomatis + peringatan Manual Override
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
