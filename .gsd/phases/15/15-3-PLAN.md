---
phase: 15
plan: 3
wave: 2
depends_on:
  - 15-1
files_modified:
  - package.json
  - src/components/settings/VehicleRatesTab.tsx
  - src/components/audit/ExceptionAuditTab.tsx
  - src/utils/exportAuditExceptionsXlsx.ts
  - src/components/QrScannerModal.tsx
  - src/components/LostTicketModal.tsx
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Tab Master Tarif (Pengaturan) menampilkan kartu kecil 'Tarif Denda Karcis Hilang (Rp)' khusus ADMIN yang terhubung langsung ke GET/PUT /api/master/settings"
    - "Halaman Log Audit Pengecualian dan Export Excel .xlsx mendukung filter & badge warna untuk KARCIS HILANG (Amber) dan TURUN KATEGORI (Oranye) melengkapi BATAL (Merah) dan VIP (Ungu)"
    - "QrScannerModal dapat memindai QR Code 6 digit via kamera (BarcodeDetector native dengan fallback lokal jsqr tanpa jaringan) dan menutup MediaStream secara bersih"
    - "LostTicketModal menampilkan pengingat SOP STNK & KTP/SIM, input wajib plat & identitas, pilihan jenis kendaraan 1-4, kalkulasi tarif + denda dari app_settings, metode bayar Tunai/QRIS, dan opsi cetak struk bukti pembayaran karcis hilang"
  artifacts:
    - "src/components/settings/VehicleRatesTab.tsx memiliki kartu pengaturan Tarif Denda Karcis Hilang (ADMIN)"
    - "src/components/audit/ExceptionAuditTab.tsx dan src/utils/exportAuditExceptionsXlsx.ts mendukung 4 kategori audit lengkap"
    - "src/components/QrScannerModal.tsx"
    - "src/components/LostTicketModal.tsx"
  key_links:
    - "QrScannerModal dan LostTicketModal siap dipasang langsung ke PosWorkspacePage.tsx di Wave 3 tanpa modifikasi ulang kontrak"
---

# Plan 15.3: Pengaturan Denda di Master Tarif, Log Audit (`LOST_TICKET` & `DOWNGRADE`), Modal Scan QR & Modal Karcis Hilang

<objective>
Melengkapi integrasi pengaturan denda karcis hilang di Tab Master Tarif, memperbarui tampilan & export Excel Log Audit untuk kategori baru (`LOST_TICKET` & `DOWNGRADE`), serta membangun dua komponen modal modular (`QrScannerModal.tsx` dan `LostTicketModal.tsx`) untuk Pos Keluar.

Purpose: Menyelesaikan seluruh komponen UI pendukung secara paralel terhadap backend Wave 2 tanpa bentrok kepemilikan file, sekaligus menjaga `PosWorkspacePage.tsx` tetap modular dan mudah dirawat.
Output: Pembaruan `VehicleRatesTab.tsx`, `ExceptionAuditTab.tsx`, `exportAuditExceptionsXlsx.ts`, penambahan `jsqr` di `package.json`, serta file baru `QrScannerModal.tsx` dan `LostTicketModal.tsx`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- package.json
- src/types/domain.ts
- src/lib/api.ts
- src/components/settings/VehicleRatesTab.tsx
- src/components/audit/ExceptionAuditTab.tsx
- src/utils/exportAuditExceptionsXlsx.ts
- src/utils/escposBuilder.ts
</context>

<tasks>

<task type="auto">
  <name>Tambahkan kartu Denda Karcis Hilang di Master Tarif dan perbarui Log Audit + Export Excel</name>
  <files>src/components/settings/VehicleRatesTab.tsx, src/components/audit/ExceptionAuditTab.tsx, src/utils/exportAuditExceptionsXlsx.ts</files>
  <action>
    1. Di `src/components/settings/VehicleRatesTab.tsx`:
       - Khusus `isAdmin` (`userRole === 'ADMIN'`), tambahkan kartu ringkas **"Tarif Denda Karcis Hilang (Rp)"** di bagian atas atau bawah tabel Master Tarif (terhubung ke `api.settings.get()` saat mount dan `api.settings.update({ lost_ticket_fine })` saat tombol Simpan diklik).
       - Sertakan input numerik (`min={0}`, `step={1000}`, `inputMode="numeric"`), tombol Simpan, serta feedback sukses/error singkat. Pastikan responsif di `390px`–`1440px`.
    2. Di `src/components/audit/ExceptionAuditTab.tsx`:
       - Perbarui dropdown filter `actionType` agar mencakup 4 kategori: `ALL` (*"Semua Jenis Pengecualian"*), `CANCELLED` (*"Dibatalkan (BATAL)"*), `VIP` (*"Gratis / VIP"*), `LOST_TICKET` (*"Karcis Hilang"*), dan `DOWNGRADE` (*"Turun Kategori"*).
       - Buat helper `getActionBadge(actionType: ExceptionActionType)` dengan warna kontras sesuai Design System:
         * `CANCELLED`: **`BATAL`** (Merah: `bg-[#FEF2F2] text-[#DC2626] border-[#DC2626]/30`)
         * `VIP`: **`VIP`** (Ungu: `bg-[#F5F3FF] text-[#7C3AED] border-[#7C3AED]/30`)
         * `LOST_TICKET`: **`KARCIS HILANG`** (Amber: `bg-[#FFFBEB] text-[#B45309] border-[#D97706]/40`)
         * `DOWNGRADE`: **`TURUN KATEGORI`** (Oranye: `bg-[#FFF7ED] text-[#C2410C] border-[#EA580C]/40`)
       - Gunakan `getActionBadge` secara konsisten di Mobile Card List (`< md`) dan Desktop Table (`md:`), serta tampilkan informasi ringkas jumlah `Karcis Hilang` & `Turun Kategori` bila > 0 di kartu ringkasan tanpa merusak layout responsif.
    3. Di `src/utils/exportAuditExceptionsXlsx.ts`:
       - Petakan `Jenis_Pengecualian` untuk semua 4 `action_type` (`'CANCELLED' -> 'BATAL'`, `'VIP' -> 'VIP'`, `'LOST_TICKET' -> 'KARCIS HILANG'`, `'DOWNGRADE' -> 'TURUN KATEGORI'`).
       - Tambahkan baris ringkasan `Total Karcis Hilang (LOST_TICKET)` dan `Total Turun Kategori (DOWNGRADE)` pada sheet `Ringkasan Audit`.
       - Ubah nama file export menjadi `log-audit-pengecualian-${billingMonth}.xlsx`.
    AVOID: Menggunakan ternary 2 cabang (`action_type === 'CANCELLED' ? 'BATAL' : 'VIP'`) yang menyebabkan `LOST_TICKET` dan `DOWNGRADE` salah tampil sebagai `VIP`.
  </action>
  <verify>npm run typecheck</verify>
  <done>Kartu Denda Karcis Hilang tampil di Tab Master Tarif khusus `ADMIN`, dan Log Audit + Export Excel menampilkan keempat kategori (`BATAL`, `VIP`, `KARCIS HILANG`, `TURUN KATEGORI`) dengan warna & label yang benar.</done>
</task>

<task type="auto">
  <name>Install jsqr dan buat komponen kamera pemindai QR offline QrScannerModal.tsx</name>
  <files>package.json, src/components/QrScannerModal.tsx</files>
  <action>
    1. Install `jsqr` (`npm install jsqr`) sebagai fallback decoder QR 100% lokal/offline (tanpa CDN, tanpa network request).
    2. Buat `src/components/QrScannerModal.tsx` dengan props ketat:
       - `isOpen: boolean`
       - `onClose: () => void`
       - `onDetected: (ticketNumber: string) => void`
    3. Implementasi pemindaian kamera:
       - Saat `isOpen` menjadi `true`, minta `navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })` dan pasang ke `<video playsInline muted autoPlay>`.
       - Prioritaskan `BarcodeDetector` native browser (`'BarcodeDetector' in window` dengan tipe interface lokal ketat — tanpa `any`) untuk `formats: ['qr_code']`.
       - Jika `BarcodeDetector` tidak tersedia atau gagal inisialisasi, otomatis gunakan fallback `jsQR(imageData.data, width, height, { inversionAttempts: 'dontInvert' })` pada `<canvas>` tersembunyi via `requestAnimationFrame` (throttled ~150ms agar hemat baterai HP Android).
       - Saat teks QR terbaca: bersihkan whitespace, ekstrak 6 digit angka (`/\b([1-9][1-9]\d{4})\b/` atau exact match `/^[1-9][1-9]\d{4}$/`), hentikan seluruh track `MediaStream`, panggil `onDetected(matched6Digit)` dan `onClose()`.
       - Pastikan seluruh `MediaStreamTrack` selalu di-`stop()` dan `cancelAnimationFrame` dijalankan saat modal ditutup atau unmount.
       - Tampilkan panduan bingkai bidik kontras tinggi, indikator mode (`Native Scanner` vs `Local QR Fallback`), dan pesan ramah bila izin kamera ditolak / perangkat tidak memiliki kamera.
    AVOID: Memuat library QR dari CDN eksternal atau membiarkan lampu kamera tetap menyala setelah modal ditutup because PWA harus bekerja 100% offline dan hemat baterai.
  </action>
  <verify>npm run typecheck</verify>
  <done>`QrScannerModal.tsx` terkompilasi tanpa `any`, memakai `BarcodeDetector` dengan fallback lokal `jsqr`, dan membersihkan `MediaStream` saat selesai/tutup.</done>
</task>

<task type="auto">
  <name>Buat modal Proses Karcis Hilang (LostTicketModal.tsx) responsif dengan opsi cetak struk</name>
  <files>src/components/LostTicketModal.tsx</files>
  <action>
    Buat `src/components/LostTicketModal.tsx` dengan props ketat:
    - `isOpen: boolean`
    - `vehicles: VehicleType[]`
    - `lostTicketFine: number`
    - `activeShift: ShiftRecord | null`
    - `isSubmitting: boolean`
    - `onClose: () => void`
    - `onSubmit: (payload: { plateNumber: string; ownerNote: string; vehicleTypeId: number; paymentMethod: 'CASH' | 'QRIS'; applyFine: boolean; printReceipt: boolean; }) => Promise<void>`
    Konten dan perilaku modal:
    1. Header bernuansa Amber (`border-amber-200 bg-amber-50`) bertajuk **"Proses Karcis Hilang"** + tombol tutup `X`.
    2. Banner pengingat SOP yang tegas: **"Wajib periksa STNK asli & KTP/SIM pengemudi sebelum memproses karcis hilang."**
    3. Input wajib:
       - **Plat Nomor (sesuai STNK)**: uppercase otomatis, placeholder `"Contoh: B 1234 XYZ"`.
       - **Catatan Identitas (Nama / No. HP / KTP-SIM)**: placeholder `"Contoh: Budi Santoso - 0812xxxx (KTP verified)"`.
    4. Pilihan **Jenis Kendaraan** (`grid-cols-2`, menampilkan `[shortcut_key]`, nama, dan tarif flat); dukung shortcut keyboard `1`–`4` saat fokus tidak di input teks.
    5. Ringkasan tarif otomatis + Checkbox **"Kenakan Denda Karcis Hilang"** (default tercentang jika `lostTicketFine > 0`), menampilkan:
       - Tarif Flat: `Rp X.XXX`
       - Denda Karcis Hilang: `Rp Y.YYY` (dari `app_settings.lost_ticket_fine`)
       - Total Tagihan: `font-mono-tabular font-extrabold text-xl`
    6. Pilihan metode bayar: **Tunai (`CASH`)** atau **QRIS (`QRIS`)** (tanpa opsi VIP).
    7. Checkbox **Cetak Struk Bukti Pembayaran Karcis Hilang** (default tercentang).
    8. Validasi lokal sebelum memanggil `onSubmit`, tombol submit disabled saat `isSubmitting` atau shift tidak aktif, dan layout responsif (`max-h-[92dvh] overflow-y-auto`, bebas horizontal overflow di `390px`).
    AVOID: Menyediakan opsi `VIP` di modal karcis hilang atau membiarkan form disubmit tanpa plat nomor STNK & catatan identitas because melanggar SOP audit.
  </action>
  <verify>npm run typecheck && npm run build</verify>
  <done>`LostTicketModal.tsx` terkompilasi bersih, responsif dari `390px` sampai `1440px`, dan lolos `npm run build`.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `npm run typecheck` dan `npm run build` lulus tanpa error (0 tipe `any`)
- [ ] `VehicleRatesTab.tsx` memuat & menyimpan `lost_ticket_fine` ke `/api/master/settings` khusus `ADMIN`
- [ ] `ExceptionAuditTab.tsx` dan `exportAuditExceptionsXlsx.ts` menampilkan badge & filter `KARCIS HILANG` (Amber) dan `TURUN KATEGORI` (Oranye)
- [ ] `QrScannerModal.tsx` dan `LostTicketModal.tsx` tersedia dan siap diintegrasikan di Wave 3
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
