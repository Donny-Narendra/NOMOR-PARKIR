---
phase: 1
plan: 2
wave: 2
depends_on: ["1.1"]
gap_closure: false
---

# Plan 1.2: Auth JWT (jose), Web Crypto PBKDF2, RBAC Middleware & Endpoint /api/auth/*

## Objective
Membangun lapisan keamanan autentikasi dan otorisasi Cloudflare Pages Functions menggunakan `jose` (JWT di HttpOnly Cookie), Web Crypto API (`PBKDF2/SHA-256`) untuk password hashing, serta middleware RBAC (`ADMIN`, `PENGAWAS`, `PETUGAS`) dan endpoint `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `migrations/0001_init.sql`
- `tsconfig.functions.json`

## Tasks

<task type="auto">
  <name>Shared Domain Types, Password Hashing & JWT Cookie Helpers</name>
  <files>
    src/types/domain.ts
    functions/api/_lib/types.ts
    functions/api/_lib/password.ts
    functions/api/_lib/jwt.ts
  </files>
  <action>
    Definisikan tipe domain ketat dan utilitas kriptografi yang kompatibel penuh dengan runtime Cloudflare Workers.

    Steps:
    1. Buat `src/types/domain.ts` berisi tipe ketat tanpa `any`: `UserRole` (`'ADMIN' | 'PENGAWAS' | 'PETUGAS'`), `UserPublic`, `VehicleType`, `ApiErrorResponse`, dan payload form login/master data.
    2. Buat `functions/api/_lib/types.ts` mendefinisikan `Env` (`DB: D1Database`, `JWT_SECRET: string`), `AuthenticatedUser`, `PagesFunctionContext`, serta helper `jsonResponse` dan `errorResponse`.
    3. Buat `functions/api/_lib/password.ts` dengan `hashPassword(plain: string)` dan `verifyPassword(plain: string, storedHash: string)` memakai `crypto.subtle` (`PBKDF2`, `SHA-256`, 100.000 iterasi, salt acak 16 byte, perbandingan konstan).
    4. Buat `functions/api/_lib/jwt.ts` dengan `signSessionToken` dan `verifySessionToken` memakai library `jose` (`SignJWT`, `jwtVerify`, algoritma `HS256`), plus fungsi pembentuk dan parser HttpOnly cookie (`np_session`, `HttpOnly; Path=/; SameSite=Lax`).

    AVOID: Menggunakan `jsonwebtoken`, `bcrypt`, atau Node `crypto` karena tidak kompatibel dengan Cloudflare Workers.
    USE: `jose` dan Web Crypto API (`crypto.subtle`) dengan TypeScript strict tanpa `any`.
  </action>
  <verify>
    npx tsc --noEmit -p tsconfig.functions.json; node --input-type=module -e "import { SignJWT, jwtVerify } from 'jose'; const sec = new TextEncoder().encode('test-secret-32-chars-minimum-1234'); const t = await new SignJWT({ sub: '1', role: 'ADMIN' }).setProtectedHeader({ alg: 'HS256' }).sign(sec); const v = await jwtVerify(t, sec); if (v.payload.role !== 'ADMIN') process.exit(1); console.log('JWT_OK');"
  </verify>
  <done>
    `tsconfig.functions.json` terkompilasi tanpa error dan verifikasi `jose` + `crypto.subtle` berhasil memvalidasi token serta menolak password/token yang salah.
  </done>
</task>

<task type="auto">
  <name>RBAC Middleware & Auth Endpoints (/api/auth/login, logout, me)</name>
  <files>
    functions/api/_lib/auth-middleware.ts
    functions/api/auth/login.ts
    functions/api/auth/logout.ts
    functions/api/auth/me.ts
  </files>
  <action>
    Implementasikan middleware RBAC dan ketiga endpoint autentikasi yang terhubung ke tabel `users` di Cloudflare D1.

    Steps:
    1. Buat `functions/api/_lib/auth-middleware.ts` berisi `getAuthenticatedUser(context)` (membaca cookie `np_session`, memverifikasi JWT via `jose`, mengecek user `is_active = 1` di D1) dan `requireRoles(context, allowedRoles)` (mengembalikan `401` jika belum login/nonaktif, `403` jika role tidak diizinkan).
    2. Buat `functions/api/auth/login.ts` (`POST /api/auth/login`): validasi `username` dan `password`, query user di D1, verifikasi password dengan `verifyPassword`, set `Set-Cookie` HttpOnly berisi JWT, dan kembalikan `{ user }` tanpa `password_hash` (`401` jika gagal).
    3. Buat `functions/api/auth/logout.ts` (`POST /api/auth/logout`): hapus cookie sesi (`Max-Age=0`) dan kembalikan `{ ok: true }`.
    4. Buat `functions/api/auth/me.ts` (`GET /api/auth/me`): kembalikan profil user aktif `{ user }` atau `401` jika tidak terautentikasi.

    AVOID: Mengembalikan kolom `password_hash` pada response JSON atau menyimpan JWT di `localStorage`.
    USE: HttpOnly Cookie dan status HTTP semantik (`200`, `400`, `401`, `403`).
  </action>
  <verify>
    npx tsc --noEmit -p tsconfig.functions.json
  </verify>
  <done>
    `tsconfig.functions.json` lulus tanpa error; seluruh handler `/api/auth/login`, `/api/auth/logout`, dan `/api/auth/me` serta helper RBAC siap mengembalikan `200 + Set-Cookie` untuk login valid, `401` untuk kredensial invalid/tanpa sesi, dan `403` untuk akses role terlarang.
  </done>
</task>

## Must-Haves
- [ ] Password hashing menggunakan Web Crypto API (`PBKDF2/SHA-256`) dan JWT menggunakan `jose` di HttpOnly Cookie.
- [ ] RBAC Middleware memvalidasi sesi aktif dan role (`ADMIN`, `PENGAWAS`, `PETUGAS`).
- [ ] Endpoint `POST /api/auth/login`, `POST /api/auth/logout`, dan `GET /api/auth/me` tidak pernah membocorkan `password_hash`.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Zero penggunaan tipe `any` pada seluruh file `functions/api/_lib/` dan `functions/api/auth/`
