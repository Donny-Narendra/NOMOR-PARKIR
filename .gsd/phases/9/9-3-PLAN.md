---
phase: 9
plan: 3
wave: 3
depends_on:
  - "9.1"
  - "9.2"
files_modified:
  - src/lib/api.ts
  - src/hooks/useOfflineSync.ts
  - src/contexts/AuthContext.tsx
  - src/pages/LoginPage.tsx
  - src/App.tsx
  - src/pages/ShiftsPage.tsx
autonomous: true
gap_closure: false
must_haves:
  truths:
    - "Ketika API mana pun (termasuk POST /api/sync/batch) membalas HTTP 401 dengan code === 'SESSION_REPLACED', auto-retry useOfflineSync langsung berhenti tanpa menghapus satu pun baris di offlineDb.sync_queue"
    - "Aplikasi langsung mengarahkan pengguna ke halaman Login dengan banner/toast peringatan jelas: 'Sesi berakhir karena akun ini digunakan di perangkat lain. Login ulang untuk melanjutkan.'"
    - "Setelah login ulang berhasil, pesan peringatan hilang dan antrean sync_queue yang tersimpan di IndexedDB otomatis disinkronkan kembali ke server"
    - "Saat POST /api/shifts/open membalas 409 Conflict dengan activeShift, ShiftsPage langsung menyinkronkan tampilan ke shift OPEN yang aktif"
  artifacts:
    - "src/lib/api.ts"
    - "src/hooks/useOfflineSync.ts"
    - "src/contexts/AuthContext.tsx"
    - "src/pages/LoginPage.tsx"
    - "src/App.tsx"
    - "src/pages/ShiftsPage.tsx"
---

# Plan 9.3: Penanganan `SESSION_REPLACED` Aman Offline & Sinkronisasi Konflik Shift (Frontend)

## Objective
Menghubungkan respons `401 SESSION_REPLACED` dari backend ke seluruh lapisan frontend (`api.ts`, `useOfflineSync.ts`, `AuthContext.tsx`, `App.tsx`, `LoginPage.tsx`) agar auto-retry berhenti seketika, `sync_queue` di IndexedDB (`Dexie.js`) tetap utuh 100%, pengguna diarahkan ke halaman Login dengan banner peringatan jelas, serta menangani respons `409 activeShift` di `ShiftsPage.tsx`.

Purpose: Melindungi data transaksi offline petugas agar tidak pernah hilang ketika sesi akun digantikan oleh perangkat lain, sekaligus memberikan umpan balik yang tegas dan mudah dipahami di Desktop, Tablet, dan Mobile Android.
Output: Pembaruan `src/lib/api.ts`, `src/hooks/useOfflineSync.ts`, `src/contexts/AuthContext.tsx`, `src/pages/LoginPage.tsx`, `src/App.tsx`, dan `src/pages/ShiftsPage.tsx`.

## Context
Load these files for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `src/hooks/useOfflineSync.ts`
- `src/contexts/AuthContext.tsx`
- `src/pages/LoginPage.tsx`
- `src/App.tsx`
- `src/pages/ShiftsPage.tsx`

## Tasks

<task type="auto">
  <name>Extend ApiClientError with code/activeShift & Global SESSION_REPLACED Event</name>
  <files>
    src/lib/api.ts
    src/pages/ShiftsPage.tsx
  </files>
  <action>
    1. Di `src/lib/api.ts`:
       - Ekspor konstanta `export const SESSION_REPLACED_EVENT = 'nomor-parkir:session-replaced';` dan `export const SESSION_REPLACED_CODE = 'SESSION_REPLACED';`.
       - Perbarui `ApiClientError` agar menyimpan properti ketat:
         ```ts
         export class ApiClientError extends Error {
           readonly status: number;
           readonly code?: string;
           readonly activeShift?: ShiftRecord;

           constructor(message: string, status: number, code?: string, activeShift?: ShiftRecord) {
             super(message);
             this.name = 'ApiClientError';
             this.status = status;
             this.code = code;
             this.activeShift = activeShift;
           }
         }
         ```
       - Di `requestJson<T>`: saat `!response.ok`, parse `errBody` sebagai `Partial<ApiErrorResponse>`, ekstrak `code` dan `activeShift`.
       - Jika `response.status === 401 && errBody.code === SESSION_REPLACED_CODE` dan `typeof window !== 'undefined'`:
         dispatch `window.dispatchEvent(new CustomEvent(SESSION_REPLACED_EVENT, { detail: { message } }))`.
       - Lempar `new ApiClientError(message, response.status, code, activeShift)`.
    2. Di `src/pages/ShiftsPage.tsx`:
       - Pada blok `catch (err)` di `handleOpenShift`, jika `err instanceof ApiClientError && err.status === 409 && err.activeShift`:
         simpan `err.activeShift` ke state `activeShift`, panggil `onActiveShiftChange(err.activeShift)`, simpan ke `offlineDb.local_active_shift.put({ key: 'current', shift: err.activeShift })`, dan tampilkan pesan informatif bahwa shift `OPEN` yang sudah aktif telah dimuat.

    AVOID: Menghapus `offlineDb.sync_queue` atau `offlineDb.local_parked` di interceptor `api.ts`.
  </action>
  <verify>npm run typecheck</verify>
  <done>`ApiClientError` membawa `code` & `activeShift`, event global `SESSION_REPLACED` terpicu pada 401 `SESSION_REPLACED`, dan `ShiftsPage.tsx` memulihkan `activeShift` dari 409 Conflict.</done>
</task>

<task type="auto">
  <name>Stop Auto-Retry on SESSION_REPLACED in useOfflineSync Without Clearing sync_queue</name>
  <files>
    src/hooks/useOfflineSync.ts
  </files>
  <action>
    Perbarui `src/hooks/useOfflineSync.ts`:
    1. Import `SESSION_REPLACED_CODE` dari `../lib/api`.
    2. Perbarui signature callback opsi menjadi:
       `onAuthError?: (status: 401 | 403, message: string, code?: string) => void;`
    3. Di blok `catch (err: unknown)` pada `executeSync`:
       - Saat `err instanceof ApiClientError && (err.status === 401 || err.status === 403)`:
         - Hentikan timer retry (`clearRetryTimer()`), set `isPausedRef.current = true`, `failureReasonRef.current = 'auth'`, `retryCountRef.current = 0`.
         - JANGAN pernah menghapus atau mengosongkan `offlineDb.sync_queue`.
         - Jika `err.status === 401 && err.code === SESSION_REPLACED_CODE`, gunakan pesan:
           `'Sesi berakhir karena akun ini digunakan di perangkat lain. Login ulang untuk melanjutkan.'`
         - Panggil `onAuthErrorRef.current?.(err.status, authMessage, err.code)`.
    4. Pastikan ketika `enabled` menjadi `false` (saat user diarahkan ke LoginPage), tidak ada timer retry yang tersisa, dan ketika user login ulang (`enabled` kembali `true`), `useOfflineSync` otomatis mereset pause `auth` dan menyinkronkan `sync_queue` yang masih tersimpan.

    AVOID: Memanggil `offlineDb.sync_queue.clear()` atau menghapus item antrean saat `401 SESSION_REPLACED`.
  </action>
  <verify>npm run typecheck</verify>
  <done>`useOfflineSync.ts` menghentikan auto-retry pada `401 SESSION_REPLACED`, meneruskan `code` ke `onAuthError`, dan mempertahankan seluruh isi `sync_queue` di Dexie.js.</done>
</task>

<task type="auto">
  <name>Wire AuthContext, App, and LoginPage for SESSION_REPLACED Redirect & Warning Banner</name>
  <files>
    src/contexts/AuthContext.tsx
    src/App.tsx
    src/pages/LoginPage.tsx
  </files>
  <action>
    1. Di `src/contexts/AuthContext.tsx`:
       - Tambahkan `sessionReplacedMessage: string | null;` dan `clearSessionReplacedMessage: () => void;` ke `AuthContextValue`.
       - Buat konstanta pesan standar:
         `const SESSION_REPLACED_BANNER_TEXT = 'Sesi berakhir karena akun ini digunakan di perangkat lain. Login ulang untuk melanjutkan.';`
       - Tambahkan listener `window.addEventListener(SESSION_REPLACED_EVENT, ...)` di `AuthProvider`:
         - Saat event diterima: panggil `void clearOfflineSession()`, set `setUser(null)`, `setIsOfflineSession(false)`, `setNeedsReauth(false)`, dan `setSessionReplacedMessage(SESSION_REPLACED_BANNER_TEXT)`.
         - JANGAN menyentuh `offlineDb.sync_queue` atau `offlineDb.local_parked`.
       - Di `refreshSession()`: jika `err instanceof ApiClientError && err.status === 401 && err.code === SESSION_REPLACED_CODE`, jalankan alur yang sama (clear offline session, `setUser(null)`, set `sessionReplacedMessage`), jangan masuk mode `needsReauth` dengan sesi offline lama.
       - Di `login()` dan `logout()`: reset `setSessionReplacedMessage(null)` saat login berhasil atau logout manual.
    2. Di `src/App.tsx`:
       - Di callback `onAuthError` pada `useOfflineSync`: jika `code === SESSION_REPLACED_CODE`, biarkan alur `SESSION_REPLACED` di `AuthContext` mengarahkan ke `LoginPage` (tidak perlu memicu banner `needsReauth` lama); untuk error 401/403 non-`SESSION_REPLACED`, pertahankan `requireReauth()`.
    3. Di `src/pages/LoginPage.tsx`:
       - Baca `sessionReplacedMessage` dari `useAuth()` serta hitung `pendingQueueCount` dari `offlineDb.sync_queue.count()` saat mount.
       - Jika `sessionReplacedMessage` tidak null, tampilkan banner peringatan mencolok (`role="alert"`, responsif Desktop/Tablet/Mobile, warna Amber/Red selaras Design System) tepat di atas form login:
         - Teks utama: `"Sesi berakhir karena akun ini digunakan di perangkat lain. Login ulang untuk melanjutkan."`
         - Jika `pendingQueueCount > 0`, tampilkan keterangan tambahan bahwa `${pendingQueueCount} transaksi offline tetap tersimpan aman di perangkat dan akan disinkronkan setelah login ulang.`

    AVOID: Menggunakan `window.location.reload()` saat redirect ke Login karena akan menghilangkan state banner peringatan; biarkan React state `user === null` merender `LoginPage` secara halus dan instan.
  </action>
  <verify>npm run typecheck</verify>
  <done>`AuthContext.tsx`, `App.tsx`, dan `LoginPage.tsx` lulus `npm run typecheck`; respons `401 SESSION_REPLACED` langsung mengarahkan ke `LoginPage` dengan banner peringatan jelas sambil menjaga `sync_queue` tetap utuh.</done>
</task>

## Verification
After all tasks, verify:
- [ ] `npm run typecheck` lulus tanpa error dan tanpa tipe `any`.
- [ ] Ketika akun login di perangkat B, request API (termasuk `/api/sync/batch`) di perangkat A menerima `401 SESSION_REPLACED`, auto-retry berhenti, `sync_queue` tetap utuh di IndexedDB, dan UI langsung beralih ke `LoginPage` dengan banner peringatan.
- [ ] Banner peringatan di `LoginPage` tampil rapi tanpa overflow di layar 360px (Mobile Android), 768px (Tablet), dan 1440px (Desktop).

## Success Criteria
- [ ] All tasks verified
- [ ] Must-haves confirmed
