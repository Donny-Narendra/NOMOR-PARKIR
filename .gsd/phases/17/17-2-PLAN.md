---
phase: 17
plan: 2
wave: 1
depends_on: []
files_modified:
  - migrations/0009_add_manual_gate_override_audit.sql
  - src/types/domain.ts
  - functions/api/parking/entry.ts
  - functions/api/audit/gate-override.ts
  - functions/api/audit/exceptions.ts
  - functions/api/sync/batch.ts
  - src/lib/api.ts
  - src/components/audit/ExceptionAuditTab.tsx
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Migrasi D1 0009_add_manual_gate_override_audit.sql memperluas constraint CHECK action_type pada exception_audit_logs secara aman untuk menyertakan 'GATE_OVERRIDE' tanpa menghapus data audit lama"
    - "POST /api/parking/entry menerima ticket_number (6 digit [1-9][1-9]0000-9999) dan entry_time opsional serta bersifat idempoten terhadap id UUID agar pola fail-safe cetak-dulu-baru-simpan menjamin nomor di kertas 100% identik dengan D1"
    - "POST /api/audit/gate-override dan operasi sync_queue 'GATE_OVERRIDE' mencatat setiap pembukaan Portal Darurat CH1/CH2 (wajib alasan) ke exception_audit_logs baik saat online maupun offline"
    - "Tipe domain TypeScript di src/types/domain.ts 100% ketat (0 any) mencakup PrinterPrintMode 'HARDWARE_BRIDGE', TicketBarcodeMode, DeviceOperationalMode 'AUTO_GATE_BRIDGE', pengaturan Mode 3, dan GATE_OVERRIDE"
    - "Tab Log Audit (ExceptionAuditTab.tsx) menampilkan badge PORTAL DARURAT dan opsi filter GATE_OVERRIDE"
  artifacts:
    - "migrations/0009_add_manual_gate_override_audit.sql terpasang ke D1 lokal"
    - "functions/api/audit/gate-override.ts menangani POST /api/audit/gate-override"
    - "functions/api/parking/entry.ts mendukung ticket_number & entry_time opsional"
    - "functions/api/sync/batch.ts memproses operasi GATE_OVERRIDE secara idempoten"
    - "src/types/domain.ts & src/lib/api.ts mengekspor kontrak tipe dan client API lengkap"
  key_links:
    - "functions/api/parking/entry.ts digunakan oleh alur ENTRY_PRESSED fail-safe di src/App.tsx setelah Bridge merespons 200 OK"
    - "functions/api/audit/gate-override.ts dan sync_queue GATE_OVERRIDE digunakan oleh src/components/EmergencyGateModal.tsx"
---

# Plan 17.2: Migrasi Audit Portal Darurat (`GATE_OVERRIDE`), `ticket_number` Opsional di Entry API & Tipe Domain Ketat

<objective>
Menyiapkan fondasi skema database D1, endpoint backend Cloudflare Pages Functions, dan kontrak tipe TypeScript ketat untuk mendukung Mode Bisnis 3 (`AUTO_GATE_BRIDGE`): (1) dukungan `ticket_number` opsional di `POST /api/parking/entry` agar karcis dapat dicetak dulu di Bridge sebelum disimpan permanen sebagai `PARKED`, dan (2) audit permanen `GATE_OVERRIDE` di `exception_audit_logs` (online & offline `sync_queue`) untuk tombol **Buka Portal Darurat CH1 / CH2**.

Purpose: Memastikan konsistensi nomor karcis 100% antara struk thermal dan D1 pada skenario fail-safe cetak-baru-simpan, sekaligus menutup celah kebocoran saat kasir membuka portal secara manual darurat.
Output: `migrations/0009_add_manual_gate_override_audit.sql`, `functions/api/audit/gate-override.ts`, serta pembaruan `src/types/domain.ts`, `functions/api/parking/entry.ts`, `functions/api/audit/exceptions.ts`, `functions/api/sync/batch.ts`, `src/lib/api.ts`, dan `src/components/audit/ExceptionAuditTab.tsx`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- migrations/0008_hybrid_dispenser_support.sql
- src/types/domain.ts
- functions/api/parking/entry.ts
- functions/api/audit/exceptions.ts
- functions/api/sync/batch.ts
- src/lib/api.ts
- src/components/audit/ExceptionAuditTab.tsx
</context>

<tasks>

<task type="auto">
  <name>Buat migrasi D1 0009_add_manual_gate_override_audit.sql & perluas tipe domain ketat di src/types/domain.ts</name>
  <files>migrations/0009_add_manual_gate_override_audit.sql, src/types/domain.ts</files>
  <action>
    1. Buat `migrations/0009_add_manual_gate_override_audit.sql` mengikuti pola safe rebuild di `migrations/0008_hybrid_dispenser_support.sql`:
       - Aktifkan `PRAGMA defer_foreign_keys = ON;`.
       - Buat `exception_audit_logs_new` dengan struktur kolom identik namun memperluas `CHECK (action_type IN ('CANCELLED', 'VIP', 'LOST_TICKET', 'DOWNGRADE', 'GATE_OVERRIDE'))`.
       - Salin seluruh baris dari `exception_audit_logs` ke `exception_audit_logs_new`, `DROP TABLE exception_audit_logs;`, `ALTER TABLE exception_audit_logs_new RENAME TO exception_audit_logs;`.
       - Buat ulang seluruh index: `idx_audit_month_type`, `idx_audit_shift`, dan `idx_audit_month_created`.
       - Terapkan ke D1 lokal via `npm run db:migrate:local`.
    2. Perbarui `src/types/domain.ts` secara ketat (0 `any`):
       - `export type DeviceOperationalMode = 'STAFF' | 'DISPENSER' | 'AUTO_GATE_BRIDGE';`
       - `export type TicketBarcodeMode = 'qr' | 'code128' | 'both';`
       - `export type PrinterPrintMode = 'webusb' | 'bluetooth' | 'browser_kiosk' | 'RAWBT' | 'HARDWARE_BRIDGE';`
       - Perluas `ThermalPrinterConfig` dengan `bridgeUrl?: string;` dan `barcodeMode?: TicketBarcodeMode;`.
       - Perluas `DispenserDeviceConfig` dengan 5 properti Mode 3:
         * `autoUseBridgePrinter: boolean;`
         * `autoPrintAndOpenEntry: boolean;`
         * `autoOpenExitGate: boolean;`
         * `backgroundEntryNotify: boolean;`
         * `autoGateCooldownSeconds: number;`
       - Perluas `ParkingEntryPayload` dengan `ticket_number?: string;` dan `entry_time?: string;`.
       - Perluas `ExceptionActionType` menambah `'GATE_OVERRIDE'` dan `ExceptionAuditSummary` menambah `gate_override_count?: number;`.
       - Tambahkan tipe Portal Darurat:
         * `export type GateChannel = 'CH1' | 'CH2';`
         * `export type GateOverrideReasonCategory = 'Kendaraan Darurat / Ambulans' | 'Sensor / Tombol Arcade Macet' | 'Karcis Tidak Keluar / Kertas Habis' | 'Tamu VIP / Pengelola' | 'Portal Gagal Terbuka Otomatis' | 'Lainnya';`
         * `export const GATE_OVERRIDE_REASON_OPTIONS: readonly GateOverrideReasonCategory[] = [...];`
         * `export interface GateOverridePayload { id?: string; gate_channel: GateChannel; reason_category: GateOverrideReasonCategory; reason_notes?: string; shift_id?: ShiftId | null; }`
         * `export interface GateOverrideSyncPayload { id: string; gate_channel: GateChannel; reason_category: GateOverrideReasonCategory; reason_notes?: string; shift_id?: ShiftId | null; created_at: string; }`
       - Perluas `SyncOperationType` menambah `'GATE_OVERRIDE'` dan tambahkan varian `{ localId?: number; idempotencyKey: string; operation: 'GATE_OVERRIDE'; payload: GateOverrideSyncPayload; createdAt: string }` pada union `SyncQueueItem`.
       - Tambahkan interface `HardwareBridgePrintPayload` (`ticketNumber?`, `entryTime?`, `siteName?`, `footerMessage?`, `barcodeMode?`, `lostTicketFine?`, `vehicleName?`, `rateText?`, `isReprint?`, `reprintTime?`, `rawEscPosBase64?`).
    AVOID: Menggunakan tipe `any` atau menghapus properti lama dari `DispenserDeviceConfig`/`ThermalPrinterConfig` because seluruh fitur Phase 1–16 harus tetap kompatibel tanpa regresi.
  </action>
  <verify>npm run db:migrate:local</verify>
  <done>Migrasi `0009_add_manual_gate_override_audit.sql` berhasil diterapkan ke D1 lokal dan seluruh kontrak tipe Phase 17 terdefinisi ketat di `src/types/domain.ts`.</done>
</task>

<task type="auto">
  <name>Dukung ticket_number opsional di entry.ts, buat endpoint gate-override.ts, & integrasikan sync_queue + ExceptionAuditTab</name>
  <files>functions/api/parking/entry.ts, functions/api/audit/gate-override.ts, functions/api/audit/exceptions.ts, functions/api/sync/batch.ts, src/lib/api.ts, src/components/audit/ExceptionAuditTab.tsx</files>
  <action>
    1. Perbarui `functions/api/parking/entry.ts`:
       - Tambahkan validasi opsional `body.ticket_number`: jika diberikan, wajib lolos regex `/^[1-9][1-9]\d{4}$/` (jika tidak valid, kembalikan `400`).
       - Tambahkan validasi opsional `body.entry_time`: jika string ISO valid (`!Number.isNaN(Date.parse(body.entry_time))`), gunakan sebagai `entryTime` (dan turunkan `billingMonth = entryTime.slice(0, 7)`).
       - Jika `body.ticket_number` diberikan, langsung pakai nomor tersebut (lewati query `SELECT MAX(...)` sehingga menghemat 1 D1 row read!) dan gunakan `INSERT OR IGNORE INTO parking_transactions (...)` agar idempoten terhadap `id` UUID yang sama. Jika tidak diberikan, jalankan generator `MAX + 1` seperti semula.
    2. Buat `functions/api/audit/gate-override.ts` (`onRequestPost`):
       - Panggil `requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS'])`.
       - Validasi `gate_channel` (`'CH1'` atau `'CH2'`), `reason_category` (string non-kosong 2–80 karakter), `reason_notes` (opsional string <= 240 karakter; wajib >= 3 karakter jika `reason_category === 'Lainnya'`), dan `id` (UUID v4 opsional, default `crypto.randomUUID()`).
       - Tentukan `resolvedShiftId`: jika `typeof body.shift_id === 'number'` gunakan itu, selain itu baca 1 baris shift `OPEN` terbaru milik `auth.user.id` (`SELECT id FROM shifts WHERE user_id = ? AND status = 'OPEN' ORDER BY id DESC LIMIT 1`).
       - Jalankan `INSERT OR IGNORE INTO exception_audit_logs` dengan:
         * `id = auditId`, `transaction_id = 'GATE-' + auditId`
         * `ticket_number = gate_channel === 'CH1' ? 'PORTAL-CH1' : 'PORTAL-CH2'`
         * `plate_number = 'MANUAL OVERRIDE'`
         * `vehicle_type_name = gate_channel === 'CH1' ? 'Portal Masuk (CH1)' : 'Portal Keluar (CH2)'`
         * `normal_rate = 0`, `action_type = 'GATE_OVERRIDE'`, `review_status = 'PENDING_REVIEW'`
       - Kembalikan `jsonResponse({ audit_log }, 201)`.
    3. Perbarui `functions/api/audit/exceptions.ts`:
       - Izinkan `'GATE_OVERRIDE'` pada `isActionType`.
       - Tambahkan `COALESCE(SUM(CASE WHEN action_type = 'GATE_OVERRIDE' THEN 1 ELSE 0 END), 0) AS gate_override_count` di `summarySql` dan kembalikan `gate_override_count` dalam objek `summary`.
    4. Perbarui `functions/api/sync/batch.ts`:
       - Tambahkan pemrosesan operasi `rawItem.operation === 'GATE_OVERRIDE'` secara idempoten (`INSERT OR IGNORE INTO exception_audit_logs`), memetakan `payload.shift_id` melalui `clientShiftIdMap` (atau fallback `openShiftRow?.id ?? null`), lalu masukkan `rawItem.idempotencyKey` ke `syncedKeys`.
    5. Perbarui `src/lib/api.ts`:
       - Tambahkan `api.audit.logGateOverride(payload: GateOverridePayload): Promise<{ audit_log: ExceptionAuditLogItem }>` memanggil `POST /api/audit/gate-override`.
    6. Perbarui `src/components/audit/ExceptionAuditTab.tsx`:
       - Tambahkan kasus `'GATE_OVERRIDE'` pada `getActionBadge` -> label `'PORTAL DARURAT'`, kelas kontras tinggi (`bg-[#FEF2F2] text-[#B91C1C] border-[#DC2626]/40`).
       - Tambahkan `<option value="GATE_OVERRIDE">Buka Portal Darurat</option>` pada dropdown filter `actionType`.
       - Tampilkan kartu ringkas `Portal Darurat` di sebelah kartu `Karcis Hilang` / `Turun Kategori` apabila `(summary.gate_override_count ?? 0) > 0`.
    AVOID: Menambahkan query tanpa indeks `billing_month` di `exceptions.ts` atau melakukan looping query D1 per item tanpa `INSERT OR IGNORE` idempoten because dapat memboroskan kuota D1 dan menimbulkan duplikasi saat sync ulang.
  </action>
  <verify>npm run typecheck:functions</verify>
  <done>`npm run typecheck:functions` lulus 0 error; `POST /api/parking/entry` menerima `ticket_number` opsional, `POST /api/audit/gate-override` + `sync/batch` mencatat `GATE_OVERRIDE`, dan `ExceptionAuditTab.tsx` menampilkannya.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `migrations/0009_add_manual_gate_override_audit.sql` diterapkan sukses ke D1 lokal
- [ ] `npm run typecheck:functions` lulus tanpa error (0 tipe `any`)
- [ ] `POST /api/parking/entry` menerima `ticket_number` 6 digit opsional secara idempoten
- [ ] `POST /api/audit/gate-override`, `functions/api/sync/batch.ts`, `functions/api/audit/exceptions.ts`, `src/lib/api.ts`, dan `ExceptionAuditTab.tsx` mendukung `GATE_OVERRIDE`
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
