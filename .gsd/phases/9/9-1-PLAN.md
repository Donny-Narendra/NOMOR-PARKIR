---
phase: 9
plan: 1
wave: 1
depends_on: []
files_modified:
  - migrations/0004_add_active_session.sql
  - functions/api/_lib/types.ts
  - functions/api/_lib/jwt.ts
  - functions/api/_lib/auth-middleware.ts
  - functions/api/auth/login.ts
  - functions/api/auth/logout.ts
  - functions/api/auth/me.ts
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "Kolom active_session_id TEXT tersedia di tabel users Cloudflare D1 lokal melalui migrations/0004_add_active_session.sql"
    - "POST /api/auth/login menghasilkan sessionId = crypto.randomUUID(), menyimpannya ke users.active_session_id, dan menyematkan sid di payload JWT jose (HttpOnly Cookie)"
    - "Auth/RBAC middleware memverifikasi signature JWT lalu menjalankan Primary Key lookup (1 row read) SELECT active_session_id, is_active FROM users WHERE id = ?"
    - "Jika is_active === 0 atau active_session_id !== jwt.sid, middleware & GET /api/auth/me mengembalikan HTTP 401 dengan { error: 'Akun ini sedang digunakan di perangkat lain. Silakan login ulang.', code: 'SESSION_REPLACED' }"
    - "POST /api/auth/logout hanya mengosongkan active_session_id = NULL jika active_session_id = jwt.sid agar logout perangkat lama tidak memutus sesi perangkat baru"
  artifacts:
    - "migrations/0004_add_active_session.sql"
    - "functions/api/_lib/types.ts"
    - "functions/api/_lib/jwt.ts"
    - "functions/api/_lib/auth-middleware.ts"
    - "functions/api/auth/login.ts"
    - "functions/api/auth/logout.ts"
    - "functions/api/auth/me.ts"
---

# Plan 9.1: Migrasi D1 `active_session_id` & Pengaman Single-Session Login (Backend)

## Objective
Menambahkan kolom `active_session_id` pada tabel `users` di Cloudflare D1 dan menerapkan mekanisme Single-Session Login di seluruh alur autentikasi & RBAC middleware Cloudflare Pages Functions (`/functions/api/`).

Purpose: Mencegah satu akun digunakan aktif secara bersamaan di dua perangkat dengan hanya menambah 1 Primary Key lookup (1 row read) per request terautentikasi agar hemat kuota harian 5 juta Rows Read Cloudflare D1.
Output: File migrasi `migrations/0004_add_active_session.sql` yang diterapkan ke D1 lokal serta pembaruan `jwt.ts`, `types.ts`, `auth-middleware.ts`, `login.ts`, `logout.ts`, dan `me.ts`.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `migrations/0001_init.sql`
- `functions/api/_lib/types.ts`
- `functions/api/_lib/jwt.ts`
- `functions/api/_lib/auth-middleware.ts`
- `functions/api/auth/login.ts`
- `functions/api/auth/logout.ts`
- `functions/api/auth/me.ts`

## Tasks

<task type="auto">
  <name>Create and Apply D1 Migration 0004_add_active_session.sql</name>
  <files>
    migrations/0004_add_active_session.sql
  </files>
  <action>
    1. Buat file migrasi baru `migrations/0004_add_active_session.sql` berisi:
       ```sql
       ALTER TABLE users ADD COLUMN active_session_id TEXT;
       ```
    2. Jalankan migrasi ke database Cloudflare D1 lokal menggunakan:
       `npx wrangler d1 migrations apply nomor-parkir-db --local`
    3. Pastikan perintah selesai dengan exit code 0 dan kolom `active_session_id` terpasang pada tabel `users` lokal.

    AVOID: Membuat index tambahan pada `active_session_id` atau men-query `WHERE active_session_id = ?` karena pencarian sesi selalu dilakukan lewat Primary Key `WHERE id = ?` (1 row read).
  </action>
  <verify>npx wrangler d1 migrations apply nomor-parkir-db --local; npx wrangler d1 execute nomor-parkir-db --local --command "PRAGMA table_info(users);"</verify>
  <done>File `migrations/0004_add_active_session.sql` ada, migrasi berhasil diterapkan ke D1 lokal, dan output `PRAGMA table_info(users)` menampilkan kolom `active_session_id` bertipe `TEXT`.</done>
</task>

<task type="auto">
  <name>Add sid Claim to JWT and 1-Row PK Session Validation in Auth Middleware</name>
  <files>
    functions/api/_lib/types.ts
    functions/api/_lib/jwt.ts
    functions/api/_lib/auth-middleware.ts
  </files>
  <action>
    1. Di `functions/api/_lib/types.ts`:
       - Tambahkan `active_session_id?: string | null;` ke interface `UserRow`.
       - Perbarui helper `errorResponse` agar dapat menerima opsional `extra?: Record<string, unknown>` (misal `code?: string` atau `activeShift?: ShiftRecord`), sehingga:
         ```ts
         export function errorResponse(
           message: string,
           status = 400,
           extra?: Record<string, unknown>
         ): Response {
           return jsonResponse({ error: message, ...(extra ?? {}) }, status);
         }
         ```
       - Pertahankan TypeScript ketat tanpa `any`.
    2. Di `functions/api/_lib/jwt.ts`:
       - Tambahkan `sid: string;` pada interface `SessionClaims`.
       - Di `signSessionToken`, sertakan `sid: claims.sid` pada payload `SignJWT`.
       - Di `verifySessionToken`, baca `const sid = payload['sid'];` dan pastikan `typeof sid === 'string' && sid.length > 0` (jika tidak valid, kembalikan `null`).
    3. Di `functions/api/_lib/auth-middleware.ts`:
       - Buat tipe hasil autentikasi ketat:
         ```ts
         export type SessionAuthResult =
           | { ok: true; user: AuthenticatedUser; sid: string }
           | { ok: false; reason: 'UNAUTHENTICATED' | 'SESSION_REPLACED'; response: Response };
         ```
       - Buat fungsi `authenticateRequest(context: ApiContext): Promise<SessionAuthResult>`:
         a. Parse cookie `SESSION_COOKIE_NAME` & verifikasi JWT via `verifySessionToken`. Jika tidak ada/tidak valid atau `userId` tidak finite -> kembalikan `UNAUTHENTICATED` (`401`).
         b. Jalankan query Primary Key lookup hemat kuota D1 (tepat 1 row read):
            ```sql
            SELECT active_session_id, is_active FROM users WHERE id = ?
            ```
            `.bind(userId).first<{ active_session_id: string | null; is_active: number }>()`.
         c. Jika `!row || row.is_active === 0 || row.active_session_id !== claims.sid`:
            kembalikan `{ ok: false, reason: 'SESSION_REPLACED', response: errorResponse('Akun ini sedang digunakan di perangkat lain. Silakan login ulang.', 401, { code: 'SESSION_REPLACED' }) }`.
         d. Jika cocok, kembalikan `{ ok: true, user: { id: userId, username: claims.username, full_name: claims.full_name, role: claims.role, is_active: 1, created_at: '' }, sid: claims.sid }`.
       - Perbarui `requireRoles(context, allowedRoles)` agar memanggil `authenticateRequest(context)` dan langsung mengembalikan `auth.response` saat `!auth.ok` (sehingga seluruh endpoint protected otomatis mengembalikan `401` + `code: 'SESSION_REPLACED'`).
       - Pertahankan `getAuthenticatedUser` (jika masih dipanggil tempat lain) sebagai wrapper di atas `authenticateRequest`.

    AVOID: Melakukan `SELECT *` atau query dengan `WHERE username = ?` di middleware; WAJIB menggunakan Primary Key `WHERE id = ?` agar selalu tepat 1 row read di Cloudflare D1.
  </action>
  <verify>npm run typecheck:functions</verify>
  <done>`types.ts`, `jwt.ts`, dan `auth-middleware.ts` lulus `npm run typecheck:functions` tanpa tipe `any`, serta middleware memvalidasi `active_session_id` dan `is_active` lewat PK lookup `WHERE id = ?`.</done>
</task>

<task type="auto">
  <name>Update Login, Conditional Logout, and /api/auth/me for Single-Session</name>
  <files>
    functions/api/auth/login.ts
    functions/api/auth/logout.ts
    functions/api/auth/me.ts
  </files>
  <action>
    1. Di `functions/api/auth/login.ts`:
       - Setelah verifikasi password berhasil:
         - Buat `const sessionId = crypto.randomUUID();`.
         - Jalankan `UPDATE users SET active_session_id = ? WHERE id = ?` dengan `.bind(sessionId, row.id).run()`.
         - Sertakan `sid: sessionId` saat memanggil `signSessionToken(...)`.
       - Kembalikan `{ user }` + HttpOnly cookie seperti sebelumnya.
    2. Di `functions/api/auth/logout.ts`:
       - Ambil token cookie via `parseCookie(context.request.headers.get('Cookie'), SESSION_COOKIE_NAME)`.
       - Jika token ada, verifikasi dengan `verifySessionToken(token, context.env.JWT_SECRET)`.
       - Jika `claims` valid dan `userId` finite, jalankan update kondisional:
         ```sql
         UPDATE users SET active_session_id = NULL WHERE id = ? AND active_session_id = ?
         ```
         dengan `.bind(userId, claims.sid).run()`.
       - Tetap hapus cookie sesi dengan `buildLogoutCookie(context.request.url)` dan kembalikan `200 { ok: true }` meskipun token sudah kedaluwarsa atau digantikan.
    3. Di `functions/api/auth/me.ts`:
       - Gunakan `authenticateRequest(context)` dari `../_lib/auth-middleware`.
       - Jika `!auth.ok`, langsung kembalikan `auth.response` (sehingga `GET /api/auth/me` juga mengembalikan `401` + `code: 'SESSION_REPLACED'` ketika sesi digantikan oleh perangkat lain).
       - Jika `auth.ok`, kembalikan `jsonResponse({ user: auth.user }, 200)`.

    AVOID: Menjalankan `UPDATE users SET active_session_id = NULL WHERE id = ?` tanpa klausa `AND active_session_id = ?` di `logout.ts`, karena akan memutus sesi perangkat baru ketika perangkat lama melakukan logout.
  </action>
  <verify>npm run typecheck:functions</verify>
  <done>`login.ts`, `logout.ts`, dan `me.ts` terkompilasi bersih, login menimpa `active_session_id`, logout kondisional menjaga sesi perangkat baru, dan `/api/auth/me` melaporkan `SESSION_REPLACED`.</done>
</task>

## Verification
After all tasks, verify:
- [ ] `migrations/0004_add_active_session.sql` berhasil diterapkan ke D1 lokal (`npx wrangler d1 migrations apply nomor-parkir-db --local`).
- [ ] `npm run typecheck:functions` lulus tanpa error dan tanpa tipe `any`.
- [ ] Query validasi sesi di `auth-middleware.ts` hanya menggunakan PK lookup `SELECT active_session_id, is_active FROM users WHERE id = ?`.

## Success Criteria
- [ ] All tasks verified
- [ ] Must-haves confirmed
