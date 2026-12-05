---
phase: 11
plan: 2
wave: 2
depends_on:
  - "11-1"
files_modified:
  - migrations/0006_add_reprint_count.sql
  - src/types/domain.ts
  - functions/api/parking/reprint.ts
  - src/lib/api.ts
  - src/pages/PosWorkspacePage.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Petugas dapat mencetak ulang karcis berstatus `PARKED` langsung dari daftar SEDANG PARKIR di Desktop (tabel) dan Mobile Android (Card List) secara 100% offline tanpa membuat transaksi baru atau mengubah `ticket_number`."
    - "Klik tombol Cetak Ulang langsung mencetak memakai mode cetak aktif (`browser_kiosk`, `webusb`, `bluetooth`, atau `RAWBT`) dengan `isReprint: true` dan `reprintTime` berformat `DD/MM HH:mm`, menampilkan toast notifikasi cepat, dan menerapkan cooldown 2 detik per transaksi."
    - "Saat online, endpoint ringan `POST /api/parking/reprint` dipanggil secara fire-and-forget untuk menambah `reprint_count` di `parking_transactions` (1 row write `WHERE id = ? AND status = 'PARKED'`); saat offline, proses cetak tetap sukses tanpa error."
    - "`npm run typecheck`, `npm run typecheck:functions`, `npm run test:printer`, dan `npm run build` lulus tanpa error maupun tipe `any`."
  artifacts:
    - "migrations/0006_add_reprint_count.sql menambahkan kolom `reprint_count INTEGER NOT NULL DEFAULT 0` pada `parking_transactions`"
    - "functions/api/parking/reprint.ts menangani `POST /api/parking/reprint` dengan 1 row write D1"
    - "src/types/domain.ts & src/lib/api.ts menyediakan tipe ketat dan `api.parking.reprint`"
    - "src/pages/PosWorkspacePage.tsx merender tombol Cetak Ulang responsif (Desktop tabel + Mobile Card List) dengan cooldown 2 detik dan fire-and-forget audit"
---

# Plan 11.2: Audit Ringan D1 (`reprint_count`) & UI Tombol Cetak Ulang di Daftar SEDANG PARKIR

<objective>
Menyediakan migrasi kolom `reprint_count` di Cloudflare D1, endpoint audit ringan non-blocking `POST /api/parking/reprint`, serta tombol **Cetak Ulang** yang responsif di daftar **SEDANG PARKIR** (`PosWorkspacePage.tsx`) untuk Desktop dan Mobile Android dengan cooldown 2 detik dan dukungan offline 100%.

Purpose: Memberikan jalan keluar cepat bagi petugas saat kertas thermal habis/macet di antrean ramai tanpa membuat karcis/transaksi baru dan tanpa menghambat kinerja offline-first maupun kuota D1.
Output: `migrations/0006_add_reprint_count.sql`, `functions/api/parking/reprint.ts`, pembaruan `src/types/domain.ts`, `src/lib/api.ts`, dan `src/pages/PosWorkspacePage.tsx`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `.gsd/phases/11/11-1-PLAN.md`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `functions/api/parking/cancel.ts`
- `src/pages/PosWorkspacePage.tsx`
</context>

<tasks>

<task type="auto">
  <name>Buat migrasi D1 0006_add_reprint_count.sql, endpoint POST /api/parking/reprint, dan API client</name>
  <files>
    migrations/0006_add_reprint_count.sql
    src/types/domain.ts
    functions/api/parking/reprint.ts
    src/lib/api.ts
  </files>
  <action>
    1. Buat `migrations/0006_add_reprint_count.sql`:
       ```sql
       ALTER TABLE parking_transactions ADD COLUMN reprint_count INTEGER NOT NULL DEFAULT 0;
       ```
       Lalu terapkan ke database D1 lokal: `npx wrangler d1 migrations apply nomor-parkir-db --local`.
    2. Perbarui `src/types/domain.ts` (tanpa `any`):
       - Tambahkan `reprint_count?: number;` pada interface `ParkingTransaction`.
       - Tambahkan interface `ReprintParkingPayload { transaction_id: string; }` dan `ReprintParkingResponse { ok: boolean; transaction_id: string; updated: boolean; }`.
    3. Buat `functions/api/parking/reprint.ts`:
       - Ekspor `onRequestPost` yang memanggil `requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS'])`.
       - Parse JSON body `Partial<ReprintParkingPayload>`, validasi `transaction_id` string non-empty (jika kosong atau JSON invalid, kembalikan `400`).
       - Jalankan TEPAT 1 statement D1 (hemat kuota: tanpa `SELECT` pendahulu):
         `UPDATE parking_transactions SET reprint_count = reprint_count + 1 WHERE id = ? AND status = 'PARKED'`
         dengan `.bind(transactionId).run()`.
       - Kembalikan `jsonResponse({ ok: true, transaction_id: transactionId, updated: (result.meta?.changes ?? 0) > 0 }, 200)`.
    4. Perbarui `src/lib/api.ts`:
       - Import `ReprintParkingPayload` dan `ReprintParkingResponse` dari `../types/domain`.
       - Tambahkan `reprint: (payload: ReprintParkingPayload): Promise<ReprintParkingResponse> => requestJson<ReprintParkingResponse>('/api/parking/reprint', { method: 'POST', body: JSON.stringify(payload) })` pada `api.parking`.

    AVOID: Membuat transaksi baru, mengubah `ticket_number`, melakukan `SELECT` sebelum `UPDATE` di `/api/parking/reprint`, atau memakai tipe `any`.
  </action>
  <verify>npx wrangler d1 migrations apply nomor-parkir-db --local; npm run typecheck; npm run typecheck:functions</verify>
  <done>
    Migrasi `0006_add_reprint_count.sql` terpasang di D1 lokal, endpoint `POST /api/parking/reprint` hanya melakukan 1 row write saat status `PARKED`, `api.parking.reprint` tersedia dengan tipe ketat, dan `npm run typecheck` + `npm run typecheck:functions` lulus.
  </done>
</task>

<task type="auto">
  <name>Tambahkan tombol Cetak Ulang responsif dan cooldown 2 detik di PosWorkspacePage.tsx</name>
  <files>
    src/pages/PosWorkspacePage.tsx
  </files>
  <action>
    Perbarui `src/pages/PosWorkspacePage.tsx` (tanpa tipe `any` dan tanpa mengubah shortcut keyboard `1-4`, `Enter`, `F2`):
    1. Tambahkan helper `formatReprintTime(date: Date): string` yang menghasilkan string `DD/MM HH:mm` (dua digit tanggal, bulan, jam 24h, dan menit, misalnya `05/12 10:15`).
    2. Tambahkan state `reprintCooldownMap: Record<string, boolean>` serta `reprintTimersRef = useRef<Map<string, number>>(new Map())`, dan bersihkan semua timer di `useEffect` unmount cleanup agar tidak ada memory leak.
    3. Tambahkan handler `handleReprintTicket = async (tx: ParkingTransaction): Promise<void>`:
       - Jika `reprintCooldownMap[tx.id]` bernilai `true`, langsung `return` (cegah double-click).
       - Set cooldown untuk `tx.id` menjadi `true`, lalu jadwalkan `window.setTimeout` selama `2000` ms untuk mengembalikannya ke `false` (simpan timer ID di `reprintTimersRef`).
       - Tampilkan toast/banner feedback segera: `setFeedback({ ok: true, text: `Mencetak ulang karcis ${tx.ticket_number} [DUPLIKAT]...` })`.
       - Panggil `dispatchTicketPrint` langsung memakai data lokal `tx` (bekerja 100% saat offline, tanpa menyentuh `api.parking.entry`, `parkedList`, atau `ticket_number`):
         - `ticketNumber: tx.ticket_number`
         - `plateNumber: tx.plate_number`
         - `vehicleName: tx.vehicle_name`
         - `entryTimeFormatted: formatTicketDateTimeWib(tx.entry_time)`
         - `amount: tx.flat_rate`
         - `receiptType: 'ENTRY'`
         - `isReprint: true`
         - `reprintTime: formatReprintTime(new Date())`
       - Jika `!printRes.ok`, tampilkan `setFeedback({ ok: false, text: printRes.message })`.
       - Jika `isOnline` bernilai `true`, panggil `void api.parking.reprint({ transaction_id: tx.id }).catch(() => undefined);` secara *fire-and-forget* (non-blocking, tidak memblokir cetak dan tidak memunculkan error jika jaringan putus mendadak).
    4. **Desktop & Tablet (Tabel `md:`):** Di kolom Aksi pada setiap baris `filteredParkedList`, tepat di sebelah kiri tombol *Batalkan* dan *Proses Keluar*, tambahkan tombol ikon printer kecil:
       - `type="button"`, `title="Cetak Ulang Karcis"`, `aria-label={`Cetak ulang karcis ${tx.ticket_number}`}`
       - `disabled={Boolean(reprintCooldownMap[tx.id])}`
       - Kelas: `min-h-[36px] min-w-[36px] px-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] inline-flex items-center justify-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed`
       - Isi: `<Printer className="w-4 h-4" />`.
    5. **Mobile Android (Card List `< md`):** Perbarui area tombol aksi di kartu Mobile (`md:hidden`) agar tombol kompak **"Cetak Ulang"** (ikon `Printer` + teks `Cetak Ulang`), **Batalkan**, dan **Proses Keluar** muat rapi tanpa horizontal overflow pada lebar `360px–390px`:
       - Susun kartu menjadi info kendaraan di atas dan grup tombol aksi di bawah (`mt-3 grid grid-cols-3 gap-1.5` atau `flex flex-wrap items-center gap-1.5`), masing-masing `min-h-[44px]` agar nyaman disentuh jari petugas.
       - Tombol Cetak Ulang memakai ikon `<Printer className="w-4 h-4 shrink-0" />` + `<span>Cetak Ulang</span>`, `disabled={Boolean(reprintCooldownMap[tx.id])}`.

    AVOID: Memanggil `api.parking.entry`, mengubah `tx.ticket_number`, memasukkan request reprint ke `offlineDb.sync_queue` (audit reprint opsional non-blocking saat online saja sesuai constraint hemat kuota D1), atau memblokir UI cetak saat offline.
  </action>
  <verify>npm run typecheck; npm run build</verify>
  <done>
    Tombol Cetak Ulang tampil rapi di Desktop tabel (ikon printer + tooltip `"Cetak Ulang Karcis"`) dan Mobile Card List (`"Cetak Ulang"` tanpa overflow), memiliki cooldown 2 detik, bekerja offline 100%, dan memanggil `POST /api/parking/reprint` secara fire-and-forget saat online.
  </done>
</task>

<task type="auto">
  <name>Jalankan verifikasi menyeluruh typecheck, unit test, dan build produksi</name>
  <files>
    tests/escposRawbt.test.ts
    src/pages/PosWorkspacePage.tsx
  </files>
  <action>
    Jalankan seluruh pemeriksaan statis, unit test printer, dan build produksi untuk memastikan tidak ada regresi TypeScript, Functions, maupun Vite bundle:
    1. `npm run typecheck`
    2. `npm run typecheck:functions`
    3. `npm run test:printer`
    4. `npm run build`

    AVOID: Melewati salah satu perintah verifikasi atau membiarkan warning/error typecheck.
  </action>
  <verify>npm run typecheck; npm run typecheck:functions; npm run test:printer; npm run build</verify>
  <done>
    Keempat perintah (`typecheck`, `typecheck:functions`, `test:printer`, `build`) selesai dengan exit code 0 tanpa error.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `migrations/0006_add_reprint_count.sql` berhasil diterapkan ke D1 lokal (`nomor-parkir-db`).
- [ ] `npm run typecheck`, `npm run typecheck:functions`, `npm run test:printer`, dan `npm run build` semuanya lulus (exit code 0).
- [ ] Tombol Cetak Ulang di `PosWorkspacePage.tsx` tidak memicu transaksi baru, menerapkan cooldown 2 detik, dan bekerja saat offline maupun online.
</verification>

<success_criteria>
- All tasks verified
- Must-haves confirmed
</success_criteria>
