---
phase: 15
plan: 4
wave: 3
depends_on:
  - 15-2
  - 15-3
files_modified:
  - src/components/OfflineClaimModal.tsx
  - src/pages/PosWorkspacePage.tsx
  - src/App.tsx
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Kotak cari F2 otomatis mendeteksi ketikan cepat / Enter 6 digit dari USB QR/Barcode Scanner dan langsung membuka transaksi yang cocok, plus tombol kamera 'Scan QR' (QrScannerModal) untuk HP/Tablet Android"
    - "Daftar SEDANG PARKIR menampilkan badge asal karcis (Petugas vs Dispenser + 'Belum Pilih Jenis'), filter pill Dispenser ({count}), serta checkbox multi-pilih + tombol 'Bersihkan Karcis Iseng' khusus PENGAWAS & ADMIN"
    - "Panel Pembayaran Keluar mendukung pemilihan kategori 2x2 [1]-[4] wajib untuk Dispenser Opsi A (dengan shortcut keyboard 1-4 saat kartu aktif), tombol 'Ubah Jenis' + input wajib 'Alasan Penurunan Kategori' saat downgrade, tombol pecahan uang cepat + hitung kembalian (text-2xl font-mono font-bold) saat Tunai, dan kartu QRIS Statis kontras tinggi saat QRIS"
    - "Saat F2 berisi 6 digit valid (^[1-9][1-9]\\d{4}$) yang tidak ditemukan, muncul banner aksi 'Proses Karcis Dispenser Manual' yang dapat bekerja online (exit-offline-claim) maupun offline (Dexie sync_queue OFFLINE_CLAIM)"
    - "Tombol Amber 'Karcis Hilang' di header panel Keluar membuka LostTicketModal, memanggil POST /api/parking/lost-ticket, memperbarui daftar parkir & shift, dan mencetak struk bukti bila dipilih"
    - "Indikator pasif 'Dispenser terakhir cetak: HH.mm WIB' dihitung dari data active yang sudah dimuat (0 request API tambahan, 0 polling)"
    - "Seluruh tampilan Pos Keluar bebas horizontal overflow di Desktop (1440px), Tablet (768px), dan Mobile Android (390px)"
  artifacts:
    - "src/components/OfflineClaimModal.tsx"
    - "src/pages/PosWorkspacePage.tsx diperbarui lengkap untuk Hybrid Exit Workspace"
    - "src/App.tsx meneruskan userRole ke PosWorkspacePage"
  key_links:
    - "PosWorkspacePage.tsx mengintegrasikan QrScannerModal, LostTicketModal, OfflineClaimModal, api.parking.*, dan offlineDb.sync_queue ('PARKING_EXIT' & 'OFFLINE_CLAIM')"
---

# Plan 15.4: Upgrade Workspace Pos Keluar Hybrid (`PosWorkspacePage.tsx`, `OfflineClaimModal.tsx` & `App.tsx`)

<objective>
Mengintegrasikan seluruh kemampuan **Hybrid Exit Workspace** ke dalam `PosWorkspacePage.tsx` (Desktop Split View & Mobile/Tablet Bottom Sheet) beserta modal klaim dispenser offline (`OfflineClaimModal.tsx`) dan prop `userRole` dari `App.tsx`.

Purpose: Memberikan kasir pengalaman keluar kendaraan yang super cepat (*keyboard-first*), aman terhadap kebocoran *downgrade* & karcis hilang, tahan kondisi dispenser/pos offline, serta responsif di semua ukuran layar dengan 0 API polling.
Output: `src/components/OfflineClaimModal.tsx`, pembaruan penuh `src/pages/PosWorkspacePage.tsx`, dan pembaruan `src/App.tsx`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- src/types/domain.ts
- src/lib/api.ts
- src/db/offlineDb.ts
- src/components/QrScannerModal.tsx
- src/components/LostTicketModal.tsx
- src/pages/PosWorkspacePage.tsx
- src/App.tsx
</context>

<tasks>

<task type="auto">
  <name>Buat OfflineClaimModal.tsx dan hubungkan userRole, Scan QR, Karcis Hilang, & Indikator Pasif Dispenser</name>
  <files>src/components/OfflineClaimModal.tsx, src/App.tsx, src/pages/PosWorkspacePage.tsx</files>
  <action>
    1. Buat `src/components/OfflineClaimModal.tsx` untuk form **Proses Karcis Dispenser Manual (Klaim Offline)**:
       - Menampilkan nomor karcis 6 digit yang diklaim (read-only besar `font-mono-tabular`), grid 2x2 pilihan jenis kendaraan (`1`–`4` dengan shortcut keyboard `1`–`4`), pilihan metode bayar (`Tunai`, `QRIS`, `VIP` + alasan wajib VIP), tombol pecahan uang cepat + hitung kembalian (jika `Tunai`), kartu nominal besar (jika `QRIS`), dan tombol submit *"Selesaikan Klaim & Bayar"*.
       - Responsif penuh (`max-h-[92dvh] overflow-y-auto`, tanpa overflow di `390px`).
    2. Di `src/App.tsx`:
       - Teruskan `userRole={user.role}` ke `<PosWorkspacePage ... />`.
    3. Di `src/pages/PosWorkspacePage.tsx`:
       - Terima prop `userRole: UserRole`.
       - Muat `lostTicketFine` 1x saat mount (online via `api.settings.get()`, simpan cache ringan di `localStorage` key `nomor_parkir_lost_ticket_fine_v1` agar tetap terbaca saat offline — 0 polling).
       - **USB QR/Barcode Scanner & Kamera Scan QR**:
         * Pada input pencarian `F2`: deteksi `onKeyDown` tombol `Enter` (atau auto-select saat tepat 6 digit valid `/^[1-9][1-9]\d{4}$/` cocok persis 1 transaksi di `parkedList`) -> langsung pilih transaksi tersebut (`handleSelectExitVehicle`) dan fokuskan aksi bayar.
         * Tambahkan tombol ikon kamera **"Scan QR"** tepat di sisi kanan kotak pencarian `F2` -> membuka `QrScannerModal` -> saat terdeteksi, isi `searchQuery` dengan 6 digit dan langsung pilih transaksi jika ada di `parkedList` (atau tampilkan banner Klaim Offline bila kosong).
       - **Tombol "Karcis Hilang"** berwarna Amber di header panel Keluar (sebelah search bar `F2`) -> membuka `LostTicketModal` -> saat submit, panggil `api.parking.lostTicket(...)`, hapus transaksi dispenser yang ditutup dari `parkedList` & `offlineDb.local_parked` (jika cocok), update `activeShift`, dan cetak struk bukti pembayaran karcis hilang via `dispatchTicketPrint` bila checkbox cetak aktif.
       - **Indikator Pasif Status Dispenser (Zero Polling)**:
         * Hitung via `useMemo` dari `parkedList` yang sudah dimuat: cari transaksi `entry_source === 'DISPENSER'` terbaru pada hari ini; jika ada, tampilkan pill pasif ringkas di header panel Keluar: *"Dispenser terakhir cetak: HH.mm WIB"* (0 query tambahan).
    AVOID: Menambahkan `setInterval` untuk mengecek status dispenser atau `lost_ticket_fine` because sistem wajib 0 API polling.
  </action>
  <verify>npm run typecheck</verify>
  <done>`OfflineClaimModal.tsx` dibuat, `userRole` diteruskan dari `App.tsx`, dan Scan QR, Karcis Hilang, serta Indikator Pasif Dispenser terpasang di `PosWorkspacePage.tsx`.</done>
</task>

<task type="auto">
  <name>Tambahkan badge asal karcis, filter Dispenser, dan aksi massal Bersihkan Karcis Iseng</name>
  <files>src/pages/PosWorkspacePage.tsx</files>
  <action>
    Perbarui bagian daftar **SEDANG PARKIR** (baik Tabel Desktop maupun Card List Mobile `< md`) di `src/pages/PosWorkspacePage.tsx`:
    1. Perluas state `parkedFilter` dari `'all' | 'overnight'` menjadi `'all' | 'overnight' | 'dispenser'` (tetap jaga callback `onParkedFilterChange` kompatibel untuk `'all' | 'overnight'` di URL).
    2. Hitung `dispenserCount` via `useMemo` dari `parkedList` (`tx.entry_source === 'DISPENSER'`).
    3. Tambahkan pill filter **`Dispenser ({dispenserCount})`** di samping `Semua` dan `Menginap >24 Jam`.
    4. Pada setiap baris tabel Desktop dan kartu Mobile:
       - Tampilkan badge ringkas asal karcis:
         * `DISPENSER`: badge indigo/teal lembut **`Dispenser`**; jika `tx.vehicle_type_id === null`, tampilkan juga label kecil kontras **`Belum Pilih Jenis`**.
         * `STAFF` (atau default): badge abu-abu/biru lembut **`Petugas`**.
    5. Khusus `userRole === 'PENGAWAS' || userRole === 'ADMIN'` saat `parkedFilter === 'dispenser' || parkedFilter === 'overnight'`:
       - Tampilkan checkbox multi-pilih hanya untuk item `entry_source === 'DISPENSER'` (plus checkbox "Pilih Semua Dispenser Tampil").
       - Tampilkan tombol aksi **"Bersihkan Karcis Iseng ({selectedCount})"** yang membuka dialog/konfirmasi input alasan singkat (default `"Pencetan iseng dispenser"`), memanggil `api.parking.bulkCancelDispenser({ transaction_ids, reason_notes })`, menghapus item terbatalkan dari `parkedList` & `offlineDb.local_parked`, dan menampilkan toast feedback jumlah karcis yang dibersihkan.
       - Reset pilihan checkbox saat ganti filter.
    AVOID: Menampilkan checkbox atau tombol "Bersihkan Karcis Iseng" kepada role `PETUGAS`, atau membiarkan karcis `STAFF` ikut terpilih di aksi bulk cancel dispenser.
  </action>
  <verify>npm run typecheck</verify>
  <done>Badge `Petugas`/`Dispenser` (+ *"Belum Pilih Jenis"*), filter pill `Dispenser`, dan multi-select **"Bersihkan Karcis Iseng"** khusus Pengawas/Admin berfungsi rapi di Desktop & Mobile.</done>
</task>

<task type="auto">
  <name>Upgrade Panel Pembayaran Keluar (Opsi A 1-4, Anti-Downgrade, Pecahan Uang, QRIS Kontras, & Banner Klaim Offline)</name>
  <files>src/pages/PosWorkspacePage.tsx</files>
  <action>
    Perbarui Panel Pembayaran Keluar (Desktop & Mobile bottom-sheet) dan shortcut keyboard di `src/pages/PosWorkspacePage.tsx`:
    1. **Kategori Kendaraan di Panel Keluar (`exitVehicleTypeId`, `isEditingExitVehicle`, `downgradeReason`)**:
       - Reset state kategori keluar setiap kali `selectedExitTx` berubah (`exitVehicleTypeId = tx?.vehicle_type_id ?? null`, `isEditingExitVehicle = false`, `downgradeReason = ''`, `cashReceived = ''`).
       - **Dispenser Opsi A (`selectedExitTx.vehicle_type_id === null`):**
         * Tampilkan grid 2x2 pilihan jenis kendaraan (`[1]`–`[4]`) dengan sorotan tegas **"Wajib Pilih Jenis Kendaraan"**.
         * Nonaktifkan tombol *Selesaikan Pembayaran* sampai `exitVehicleTypeId !== null`.
       - **Karcis Sudah Berkategori (`selectedExitTx.vehicle_type_id !== null`):**
         * Tampilkan tombol kecil **"Ubah Jenis"** di samping nama kendaraan. Saat diklik, tampilkan grid 2x2 pilihan jenis kendaraan.
         * Bandingkan tarif kategori terpilih (`selectedExitVehicle.flat_rate`) terhadap tarif awal (`selectedExitTx.flat_rate`):
           - Jika tarif lebih tinggi (Upgrade): langsung perbarui nominal tagihan & tampilkan badge kecil hijau *"Upgrade Kategori"*.
           - Jika tarif lebih rendah (Downgrade): munculkan kotak peringatan oranye + input wajib **"Alasan Penurunan Kategori"**; nonaktifkan tombol *Selesaikan Pembayaran* bila alasan kosong (< 3 karakter).
       - **Keyboard-First Shortcut `1`–`4` & Shortcut Bayar**:
         * Saat kartu pembayaran keluar aktif (misal `selectedExitTx` membutuhkan pilih kategori Opsi A atau sedang mode `isEditingExitVehicle` atau sedang di tab/panel keluar dengan fokus di luar input), tombol `1`–`4` memilih `exitVehicleTypeId` sesuai `shortcut_key`. Pertahankan shortcut `1`–`4` di panel Entry saat pengguna berada di konteks Entry dan tidak sedang memilih kategori Opsi A / modal.
         * Tambahkan shortcut cepat bayar (misal `Ctrl+Enter` / `Alt+Enter` saat kartu pembayaran aktif) tanpa mengganggu `Enter` pada form Entry maupun scan USB di `F2`.
       - Teruskan `vehicle_type_id` (bila dipilih/diubah) & `downgrade_reason` (bila downgrade) baik ke `api.parking.exit(...)` (online) maupun ke `offlineDb.sync_queue` (`PARKING_EXIT` saat offline).
    2. **Tombol Pecahan Uang Cepat & Hitung Kembalian (Saat `paymentMethod === 'CASH'`)**:
       - Tampilkan baris tombol cepat responsif (`flex-wrap gap-1.5`): **`Uang Pas`**, **`Rp 10.000`**, **`Rp 20.000`**, **`Rp 50.000`**, **`Rp 100.000`** + input numerik manual **"Uang Diterima"**.
       - Hitung otomatis kembalian (`cashReceivedNum - computedTotal`) dan tampilkan kotak hasil **Kembalian** besar (`font-mono font-bold text-2xl`) — hijau jika `>= 0`, merah jika kurang (dengan label *"Kurang Rp ..."*).
    3. **Tampilan Kontras Tinggi QRIS Statis (Saat `paymentMethod === 'QRIS'`)**:
       - Tampilkan kartu tagihan berlatar gelap/kontras tinggi (`bg-[#0F172A] text-white border-2 border-[#2563EB]`) dengan nominal sangat besar (`text-2xl sm:text-3xl font-mono font-extrabold`) + label **`SIAP SCAN QRIS`** agar jelas bagi petugas dan pengunjung.
    4. **Banner Jalur Cepat "Klaim Karcis Dispenser Offline"**:
       - Saat `searchQuery.trim()` cocok `/^[1-9][1-9]\d{4}$/` dan `filteredParkedList.length === 0`:
         * Tampilkan banner aksi mencolok: *"Nomor karcis [{ticket}] belum ditemukan (kemungkinan dispenser sedang offline)."* dengan tombol **"Proses Karcis Dispenser Manual"** yang membuka `OfflineClaimModal`.
         * Saat submit dari `OfflineClaimModal`:
           - Online: panggil `api.parking.exitOfflineClaim(...)`, update `activeShift`, set `lastCompletedExit`, bersihkan `searchQuery`.
           - Offline (atau network error): antrekan ke `offlineDb.sync_queue` dengan `operation: 'OFFLINE_CLAIM'`, `idempotencyKey: `offline-claim:${id}``, panggil `onQueueChanged()`, set `lastCompletedExit`, dan tampilkan feedback sukses mode offline.
    AVOID: Menyebabkan *horizontal overflow* di Mobile `390px` (pastikan semua flex container menggunakan `flex-wrap` / `min-w-0` dan grid menggunakan `grid-cols-2`), atau membiarkan tombol submit Opsi A aktif sebelum `exitVehicleTypeId` dipilih.
  </action>
  <verify>npm run typecheck && npm run typecheck:functions && npm run build</verify>
  <done>Seluruh alur Hybrid Exit Workspace (Scan QR, Opsi A `1`–`4`, Anti-Downgrade, Pecahan Uang + Kembalian, QRIS Kontras Tinggi, Klaim Dispenser Offline, Karcis Hilang, Bulk Cancel, & Indikator Pasif) terintegrasi bersih dan lulus `typecheck`, `typecheck:functions`, serta `build`.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus tanpa error (0 tipe `any`)
- [ ] Uji empiris D1 lokal (`wrangler`):
  - Dispenser Opsi A (`vehicle_type_id: null`) diproses keluar dengan `vehicle_type_id: 2` -> `status = 'COMPLETED'`, `amount = 5000`, muncul akurat di Dashboard Laporan
  - Anti-Downgrade Mobil -> Motor tanpa `downgrade_reason` -> `400`; dengan alasan -> `200` + masuk `exception_audit_logs` (`DOWNGRADE`)
  - `POST /api/parking/exit-offline-claim` untuk `110088` -> `200`, lalu `ENTRY` `110088` via `/api/sync/batch` -> terskip aman (`skipped_already_claimed`) tanpa baris `PARKED` ganda
  - `POST /api/parking/lost-ticket` -> menutup 1 karcis dispenser `PARKED` tertua hari itu, menyimpan plat STNK, menghitung tarif + denda, dan mencatat `exception_audit_logs` (`LOST_TICKET`)
- [ ] Uji visual responsif Desktop (`1440px`), Tablet (`768px`), & Mobile Android (`390px`): bebas *horizontal overflow* dan 0 request API saat didiamkan 60 detik
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
