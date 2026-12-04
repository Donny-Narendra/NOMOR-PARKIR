---
phase: 2
plan: 3
wave: 3
depends_on: ["2.2"]
gap_closure: false
---

# Plan 2.3: Modul Printer Thermal 58mm/80mm & Tab Konfigurasi Printer

## Objective
Membangun modul cetak karcis thermal `58mm`/`80mm` (ESC/POS via WebUSB/WebSerial dan fallback Browser Print Kiosk Mode) beserta Tab Konfigurasi Printer Thermal pada Halaman Pengaturan sesuai desain Google Stitch.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/types/domain.ts`
- `src/pages/SettingsPage.tsx`
- Stitch HTML Pengaturan (`projects/7557117105333144117/files/1e1a01ab2a6c48bca538605c613880b6`)

## Tasks

<task type="auto">
  <name>ESC/POS Builder & Service Cetak Thermal (WebUSB/WebSerial + Browser Print)</name>
  <files>
    src/lib/thermalEscPos.ts
    src/lib/printer.ts
  </files>
  <action>
    Implementasikan formatter ESC/POS murni dan layanan cetak thermal yang mendukung `58mm` (32 kolom) dan `80mm` (48 kolom).

    Steps:
    1. Buat `src/lib/thermalEscPos.ts` untuk menyusun buffer `Uint8Array` perintah ESC/POS (init, align center/left, bold, paper cut, format baris karcis dengan nama tempat wisata, no. karcis, plat nomor, jenis kendaraan, jam masuk, tarif Rp, dan footer).
    2. Buat `src/lib/printer.ts` berisi `loadPrinterConfig()`, `savePrinterConfig()`, `printViaBrowserKiosk()`, `printViaWebSerial()`, dan `printParkingTicket(ticket, config)` dengan tipe ketat tanpa `any` (termasuk type guard aman untuk `navigator.serial` / `navigator.usb`).

    AVOID: Menggunakan tipe `any` untuk WebSerial/WebUSB API browser.
    USE: Interface TypeScript lokal yang aman (`SerialPortLike`, `NavigatorWithSerial`) dan fallback otomatis ke Browser Print Kiosk Mode.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `thermalEscPos.ts` dan `printer.ts` terkompilasi bersih dengan TypeScript strict serta mendukung penyimpanan preferensi di `localStorage`.
  </done>
</task>

<task type="auto">
  <name>Tab Konfigurasi Printer Thermal Sesuai Desain Google Stitch</name>
  <files>
    src/components/settings/PrinterConfigTab.tsx
    src/pages/SettingsPage.tsx
  </files>
  <action>
    Implementasikan Tab `Konfigurasi Printer Thermal` selaras dengan kartu bawah pada layar Stitch `Pengaturan Sistem` (`da72282a1a304188926cb840caabab53`).

    Steps:
    1. Buat `src/components/settings/PrinterConfigTab.tsx`: layout 2 kolom — Kiri form konfigurasi (radio Mode Cetak `WebUSB / WebSerial (Direct Print)` vs `Browser Print (Kiosk Mode)`, toggle Lebar Kertas `58mm` vs `80mm`, input `Nama Tempat Wisata`, input `Pesan Footer Karcis`, tombol `Simpan Konfigurasi` & `Tes Cetak Karcis`); Kanan preview visual struk thermal hitam-putih bergerigi (`JetBrains Mono`) yang berubah live mengikuti input dan lebar `58mm`/`80mm`.
    2. Perbarui `src/pages/SettingsPage.tsx` agar tab ketiga me-render `<PrinterConfigTab />`.

    AVOID: Mengubah estetika struk thermal bergerigi atau mengurangi ukuran tinggi tombol (`min-h-[44px]`).
    USE: Desain persis Stitch Pengaturan Sistem dan persistensi `loadPrinterConfig`/`savePrinterConfig`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    Tab `Konfigurasi Printer Thermal` menampilkan preview struk live `58mm`/`80mm`, menyimpan preferensi ke `localStorage`, dan mendukung `Tes Cetak Karcis`.
  </done>
</task>

## Must-Haves
- [ ] Builder ESC/POS `58mm`/`80mm` dan fallback Browser Print tersedia tanpa `any`.
- [ ] `PrinterConfigTab` selaras dengan desain Google Stitch dan terpasang di `SettingsPage.tsx`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run typecheck` exit code 0
