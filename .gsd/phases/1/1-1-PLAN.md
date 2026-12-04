---
phase: 1
plan: 1
wave: 1
depends_on: []
gap_closure: false
---

# Plan 1.1: Fondasi Proyek Vite+React+TS Strict, Tailwind Stitch Tokens & Migrasi D1

## Objective
Menyiapkan fondasi proyek frontend (React + Vite + TypeScript strict + Tailwind CSS selaras dengan Design System Google Stitch) dan konfigurasi Cloudflare Pages + D1 (`wrangler.toml`, migrasi SQL 5 tabel utama, serta seed awal `vehicle_types` dan `users`). Fondasi ini menjadi prasyarat seluruh endpoint API dan integrasi UI di fase-fase berikutnya.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `.gsd/STACK.md`
- `src/components/NetworkStatusBadge.tsx`

## Tasks

<task type="auto">
  <name>Scaffold Vite + React + TypeScript Strict + Tailwind + Wrangler</name>
  <files>
    package.json
    tsconfig.json
    tsconfig.functions.json
    vite.config.ts
    tailwind.config.js
    postcss.config.js
    index.html
    src/index.css
    src/main.tsx
    wrangler.toml
    .dev.vars.example
    .gitignore
  </files>
  <action>
    Inisialisasi konfigurasi aplikasi Vite + React + TypeScript strict dan Cloudflare Pages/D1 tanpa menghapus `src/components/NetworkStatusBadge.tsx`.

    Steps:
    1. Buat `package.json` dengan scripts `dev`, `build` (`tsc --noEmit && vite build`), `preview`, `typecheck`, `typecheck:functions`, `db:migrate:local`, dan `db:seed:local`. Install dependencies (`react`, `react-dom`, `jose`, `lucide-react`) dan devDependencies (`typescript`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `postcss`, `autoprefixer`, `wrangler`, `@cloudflare/workers-types`, `@types/react`, `@types/react-dom`).
    2. Konfigurasi `tsconfig.json` dengan `strict: true`, `noImplicitAny: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, serta `tsconfig.functions.json` yang meng-include `functions/**/*.ts` dengan `@cloudflare/workers-types`.
    3. Konfigurasi `tailwind.config.js`, `index.html`, dan `src/index.css` sesuai Google Stitch `NOMOR-PARKIR Design System` (`#F8FAFC`, `#FFFFFF`, `#E2E8F0`, `#0F172A`, `#475569`, `#2563EB`, `#16A34A`, `#D97706`, `#DC2626`, `#7C3AED`; font `Plus Jakarta Sans`, `Inter`, `JetBrains Mono` serta class `.font-mono-tabular`).
    4. Buat `wrangler.toml` dengan `pages_build_output_dir = "dist"` dan binding D1 `DB` (`database_name = "nomor-parkir-db"`, `migrations_dir = "migrations"`), serta `.dev.vars.example` berisi `JWT_SECRET`, dan `.gitignore` (`node_modules`, `dist`, `.wrangler`, `.dev.vars`).

    AVOID: Menggunakan `any` pada konfigurasi atau menghapus `src/components/NetworkStatusBadge.tsx` yang sudah ada.
    USE: TypeScript strict mode penuh dan token warna/tipografi persis dari desain Google Stitch.
  </action>
  <verify>
    npm install; npx tsc --noEmit
  </verify>
  <done>
    `npm install` dan `npx tsc --noEmit` exit code 0, serta `src/components/NetworkStatusBadge.tsx` tetap utuh dan terkompilasi tanpa error.
  </done>
</task>

<task type="auto">
  <name>Buat Migrasi SQL D1 (5 Tabel) & Seed Awal</name>
  <files>
    migrations/0001_init.sql
    migrations/0002_seed.sql
    scripts/generate-seed-hash.mjs
  </files>
  <action>
    Buat skema database Cloudflare D1 (SQLite) dan data seed awal sesuai `.gsd/SPEC.md`.

    Steps:
    1. Buat `migrations/0001_init.sql` mendefinisikan 5 tabel:
       - `users` (`id`, `username` UNIQUE, `password_hash`, `full_name`, `role` CHECK IN `('ADMIN','PENGAWAS','PETUGAS')`, `is_active`, `created_at`)
       - `vehicle_types` (`id`, `name`, `flat_rate`, `shortcut_key`, `is_active`)
       - `shifts` (`id`, `user_id`, `opened_at`, `closed_at`, `opening_cash`, `expected_cash`, `actual_cash`, `expected_qris`, `vip_count`, `status` CHECK IN `('OPEN','CLOSED','VERIFIED')`, `verified_by`, `notes`)
       - `parking_transactions` (`id` TEXT PRIMARY KEY UUID v4, `ticket_number`, `plate_number`, `vehicle_type_id`, `entry_time`, `exit_time`, `entry_shift_id`, `exit_shift_id`, `status` CHECK IN `('PARKED','COMPLETED','CANCELLED')`, `payment_method` CHECK IN `('CASH','QRIS','VIP')`, `amount`, `is_vip`, `vip_reason`, `billing_month`, `created_at`) beserta 4 index: `status`, `billing_month`, `ticket_number`, `plate_number`.
       - `monthly_summaries` (`id`, `billing_month`, `vehicle_type_id`, `total_vehicles`, `total_cash_count`, `total_cash_amount`, `total_qris_count`, `total_qris_amount`, `total_vip_count`, `closed_at`, `UNIQUE(billing_month, vehicle_type_id)`).
    2. Buat `scripts/generate-seed-hash.mjs` menggunakan `crypto.subtle` (PBKDF2-HMAC-SHA256) untuk menghasilkan hash password seed yang identik formatnya dengan backend Workers.
    3. Buat `migrations/0002_seed.sql` untuk seed 4 `vehicle_types` (`Motor` 3000/`1`, `Mobil Pribadi` 5000/`2`, `Elf/Hiace` 15000/`3`, `Bus Pariwisata` 25000/`4`) dan 3 akun awal (`admin` ADMIN, `pengawas` PENGAWAS, `petugas` PETUGAS) dengan `INSERT OR IGNORE`.

    AVOID: Menggunakan hash bcrypt atau format password yang tidak kompatibel dengan Web Crypto API di Cloudflare Workers.
    USE: PBKDF2-SHA256 (`pbkdf2$100000$<salt_hex>$<hash_hex>`) dan `INSERT OR IGNORE` agar migrasi aman diulang.
  </action>
  <verify>
    npx wrangler d1 migrations apply nomor-parkir-db --local; npx wrangler d1 execute nomor-parkir-db --local --command "SELECT COUNT(*) AS cnt FROM vehicle_types; SELECT username, role FROM users;"
  </verify>
  <done>
    Migrasi lokal D1 berhasil diterapkan dan query mengembalikan 4 baris `vehicle_types` (`1`-`4`) serta 3 baris `users` (`admin`, `pengawas`, `petugas`).
  </done>
</task>

## Must-Haves
- [ ] `package.json`, `tsconfig.json`, `tsconfig.functions.json`, dan `wrangler.toml` terkonfigurasi dengan TypeScript strict mode.
- [ ] 5 tabel D1 beserta index dan constraint `UNIQUE` sesuai `.gsd/SPEC.md` berhasil dimigrasikan ke D1 lokal.
- [ ] Seed awal `vehicle_types` (4 jenis) dan `users` (3 role) tersedia di D1 lokal.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `src/components/NetworkStatusBadge.tsx` tetap terkompilasi tanpa error
