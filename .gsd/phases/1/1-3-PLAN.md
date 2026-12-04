---
phase: 1
plan: 3
wave: 3
depends_on: ["1.2"]
gap_closure: false
---

# Plan 1.3: CRUD API Cloudflare D1 Master Tarif Kendaraan & Manajemen Pengguna

## Objective
Mengimplementasikan API CRUD Cloudflare Pages Functions yang terhubung ke Cloudflare D1 untuk Tab Master Tarif Kendaraan (`/api/master/vehicles`) dan Tab Manajemen Pengguna (`/api/users`) dengan proteksi RBAC dan validasi input yang ketat.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `functions/api/_lib/auth-middleware.ts`
- `functions/api/_lib/password.ts`
- `migrations/0001_init.sql`

## Tasks

<task type="auto">
  <name>CRUD API Master Tarif Kendaraan (/api/master/vehicles)</name>
  <files>
    functions/api/master/vehicles/index.ts
    functions/api/master/vehicles/[id].ts
  </files>
  <action>
    Implementasikan endpoint CRUD untuk tabel `vehicle_types` selaras dengan kolom tabel Tab Master Tarif Kendaraan di desain Stitch.

    Steps:
    1. Buat `functions/api/master/vehicles/index.ts`:
       - `onRequestGet`: membutuhkan autentikasi (`ADMIN`, `PENGAWAS`, `PETUGAS`), mengembalikan daftar `vehicle_types` diurutkan berdasarkan `shortcut_key ASC, id ASC`.
       - `onRequestPost`: khusus `ADMIN` (`requireRoles(ctx, ['ADMIN'])`); validasi `name` (non-empty), `flat_rate` (integer `>= 0`), `shortcut_key` (string non-empty), `is_active` (default `1`), insert ke D1 dan kembalikan `201` dengan record baru.
    2. Buat `functions/api/master/vehicles/[id].ts`:
       - `onRequestPut`: khusus `ADMIN`; validasi parameter `id` numerik dan payload (`name`, `flat_rate`, `shortcut_key`, `is_active`), update ke D1, kembalikan `404` jika `id` tidak ditemukan atau `200` dengan record terbaru.

    AVOID: Mengizinkan `PETUGAS` atau `PENGAWAS` mengubah master tarif kendaraan.
    USE: Prepared statements D1 (`env.DB.prepare(...).bind(...)`) untuk mencegah SQL injection dan validasi tipe ketat.
  </action>
  <verify>
    npx tsc --noEmit -p tsconfig.functions.json
  </verify>
  <done>
    Endpoint `GET/POST /api/master/vehicles` dan `PUT /api/master/vehicles/:id` terkompilasi bersih, menegakkan RBAC (`ADMIN` only untuk write), dan mengembalikan status `200`/`201`/`400`/`403`/`404` sesuai validasi.
  </done>
</task>

<task type="auto">
  <name>CRUD API Manajemen Pengguna (/api/users)</name>
  <files>
    functions/api/users/index.ts
    functions/api/users/[id].ts
  </files>
  <action>
    Implementasikan endpoint CRUD untuk tabel `users` yang diproteksi khusus `ADMIN`.

    Steps:
    1. Buat `functions/api/users/index.ts`:
       - `onRequestGet`: khusus `ADMIN`; select `id, username, full_name, role, is_active, created_at` (tanpa `password_hash`) dari D1 `users`.
       - `onRequestPost`: khusus `ADMIN`; validasi `username`, `password` (minimal 6 karakter), `full_name`, `role` (`'ADMIN' | 'PENGAWAS' | 'PETUGAS'`), cek duplikasi `username` (`409 Conflict`), hash password dengan `hashPassword`, insert ke D1, kembalikan `201` tanpa `password_hash`.
    2. Buat `functions/api/users/[id].ts`:
       - `onRequestPut`: khusus `ADMIN`; update `full_name`, `role`, `is_active`, dan re-hash `password` hanya jika field `password` non-kosong dikirim; kembalikan `404` jika user tidak ada atau `200` dengan data user terbarui tanpa `password_hash`.

    AVOID: Memilih `SELECT *` yang mengembalikan `password_hash` ke response API.
    USE: Kolom eksplisit pada query `SELECT` dan `409 Conflict` saat username sudah terdaftar.
  </action>
  <verify>
    npx tsc --noEmit -p tsconfig.functions.json
  </verify>
  <done>
    Endpoint `GET/POST /api/users` dan `PUT /api/users/:id` terkompilasi bersih, menolak non-ADMIN (`403`), menolak username duplikat (`409`), dan tidak pernah mengembalikan `password_hash`.
  </done>
</task>

## Must-Haves
- [ ] `GET/POST /api/master/vehicles` dan `PUT /api/master/vehicles/:id` terhubung penuh ke tabel D1 `vehicle_types`.
- [ ] `GET/POST /api/users` dan `PUT /api/users/:id` terhubung penuh ke tabel D1 `users` khusus `ADMIN`.
- [ ] Seluruh query menggunakan D1 prepared statements dan response API bebas dari `password_hash`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npx tsc --noEmit -p tsconfig.functions.json` exit code 0
