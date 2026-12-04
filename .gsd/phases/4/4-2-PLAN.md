---
phase: 4
plan: 2
wave: 2
depends_on: ["4.1"]
gap_closure: false
---

# Plan 4.2: Modul Export Client-Side (CSV, Excel, PDF)

## Objective
Membangun utilitas export laporan keuangan client-side (`CSV`, `Excel`, dan `PDF`) dalam TypeScript murni tanpa dependensi berat sehingga admin dan pengawas dapat mengunduh atau mencetak laporan langsung dari pos parkir.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/types/domain.ts`

## Tasks

<task type="auto">
  <name>Utility Export CSV, Excel & PDF Client-Side</name>
  <files>
    src/lib/exportReport.ts
  </files>
  <action>
    Implementasikan tiga fungsi export laporan dalam TypeScript ketat tanpa tipe `any`.

    Steps:
    1. `exportTransactionsToCsv(transactions, billingMonth)`: bentuk CSV RFC 4180 dengan UTF-8 BOM (`\uFEFF`) agar terbaca rapi di Microsoft Excel Indonesia, lengkap dengan header kolom (No. Karcis, Waktu Masuk, Waktu Keluar, Plat Nomor, Jenis Kendaraan, Metode Bayar, Nominal, Keterangan VIP).
    2. `exportTransactionsToExcel(report, billingMonth)`: hasilkan spreadsheet XML/HTML table berformat `.xls` dengan ringkasan KPI bulan berjalan dan tabel rincian transaksi untuk diunduh langsung.
    3. `exportReportToPdf(report, billingMonth)`: render laporan A4 landscape bersih (header NOMOR-PARKIR, 4 ringkasan KPI, rincian kendaraan, dan tabel transaksi) melalui hidden iframe + `window.print()`.

    AVOID: Menggunakan `any` atau membiarkan karakter HTML/CSV tidak ter-escape.
    USE: Sanitasi sel CSV/HTML yang aman dan pembersihan ObjectURL/iframe setelah export.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `src/lib/exportReport.ts` terkompilasi bersih dengan `npm run typecheck` dan menyediakan export CSV, Excel, serta PDF.
  </done>
</task>

## Must-Haves
- [ ] Export CSV, Excel, dan PDF berjalan murni di sisi klien tanpa error TypeScript.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run typecheck` exit code 0
