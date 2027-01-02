---
phase: 17
plan: 5
completed_at: 2027-01-02T21:20:00+07:00
duration_minutes: 10
---

# Summary: Plan 17.5 — Alur Pintu Masuk Otomatis (`ENTRY_PRESSED` Fail-Safe), Guard `beforeunload`, & Workspace Pos Keluar Mode 3 (CH2 + Override Darurat)

## Results
- 3 tasks completed (3 atomic task commits)
- All verifications passed (`typecheck`, `typecheck:functions`, `build`, `test:printer` 20/20, `hardware-bridge` `npm test` 8/8, zero `any` in modified/created files)
- Zero regression to Mode 1 (`STAFF`) and Mode 2 (`DISPENSER`)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Fail-safe `ENTRY_PRESSED`, non-blocking toasts, config sync, & `beforeunload` guard in `src/App.tsx` (+ verified `DispenserKioskPage.tsx` compatibility with `HARDWARE_BRIDGE`) | `6d04765` | ✅ |
| 2 | `src/components/EmergencyGateModal.tsx` for audited CH1/CH2 emergency gate override (online & offline `sync_queue`) | `2fceabc` | ✅ |
| 3 | `src/pages/PosWorkspacePage.tsx` Mode 3 layout (4/8 split, Entry Status Panel, silent `PARKED_LIST_CHANGED_EVENT` prepend, `F2` auto-focus, active vehicles `1`–`9`, `Sudah Dibayar & Buka Portal Keluar [Enter]` -> CH2 auto-open + Manual Override warning) & `lastAutoGateEntry`/`lastAutoGateError` wiring in `src/App.tsx` | `6bdc9ce` | ✅ |

## Deviations Applied
- [Rule 3 - Blocking] In Task 1, `lastAutoGateEntry` and `lastAutoGateError` state wiring to `<PosWorkspacePage />` was completed together with Task 3 so Task 1 passed `npm run typecheck` cleanly with zero unused variables and zero unknown-prop errors.
- [Rule 1 - Bug/Cleanup] `src/pages/DispenserKioskPage.tsx` had already been migrated from `'local_bridge'` to `'HARDWARE_BRIDGE'` in Plan 17.3 (verified via `Select-String` — 0 occurrences of `local_bridge` in `DispenserKioskPage.tsx` and `App.tsx`); no redundant edit was made to `DispenserKioskPage.tsx`.
- [Rule 2 - Missing Critical] In `src/App.tsx`, background `ENTRY_PRESSED` handling is strictly gated to `dispenserConfig.deviceMode === 'AUTO_GATE_BRIDGE'` without silent auto-open shifts, and falls back to `offlineDb.sync_queue` on network error, `401`, or `>= 500` after a physical ticket is already printed (`res.ok` or `res.printed`). When `!res.ok && !res.printed` (`502`/timeout/unreachable), neither `PARKED` nor sequence/paper counters are written.
- [Rule 2 - Missing Critical] In `src/pages/PosWorkspacePage.tsx`, disabled the exit submit button when `paymentMethod === 'VIP' && !vipReason` (in addition to missing category/downgrade checks) and added `Escape` dismissal to `EmergencyGateModal.tsx`.

## Key Behaviors Delivered
- **`src/App.tsx`**
  - Subscribes to `DISPENSER_CONFIG_CHANGED_EVENT` & `PRINTER_CONFIG_CHANGED_EVENT` to keep `dispenserConfig` and `bridgeActive` synced instantaneously (`ensureBridgeConnected()` / `disconnectBridge()`).
  - Activates native `beforeunload` confirmation guard whenever `deviceMode === 'AUTO_GATE_BRIDGE'` and `activeShift?.status === 'OPEN'`.
  - Background `ENTRY_PRESSED` handler enforces: `autoPrintAndOpenEntry` toggle, mandatory `OPEN` shift (no silent auto-open; plays error beep + amber toast + sets `lastAutoGateError`), in-flight lock + `autoGateCooldownSeconds` cooldown, `peekNextDailyTicketNumber()` before printing, fail-safe `printAndOpenEntry()` BEFORE saving `PARKED`, sequence/paper commit only when `res.ok || res.printed`, online `POST /api/parking/entry` with offline `Dexie.js` fallback, `PARKED_LIST_CHANGED_EVENT` carrying `{ transaction, source: 'auto_gate_bridge' }`, and non-blocking `pointer-events-none` floating toasts.
  - Passes `onOpenHardwareSettings` to `<AppShell />` (opens Settings -> `printer` tab) and `lastAutoGateEntry` / `lastAutoGateError` to `<PosWorkspacePage />`.
- **`src/components/EmergencyGateModal.tsx`**
  - Responsive accessible modal (`role="dialog"`, `aria-modal="true"`) for CH1 / CH2 emergency override with mandatory reason from `GATE_OVERRIDE_REASON_OPTIONS` and notes required (>= 3 chars) when `'Lainnya'` is selected.
  - Calls `openEntryGate()` / `openExitGate()` first; if Bridge fails, displays inline error without closing the modal.
  - Logs `GATE_OVERRIDE` to `api.audit.logGateOverride()` online or queues `GATE_OVERRIDE` in `offlineDb.sync_queue` offline/network/401/5xx.
- **`src/pages/PosWorkspacePage.tsx`**
  - Mode 3 (`AUTO_GATE_BRIDGE`) uses `lg:col-span-4` Status Pintu Masuk Otomatis + `lg:col-span-8` Kendaraan Keluar & Pembayaran (default mobile tab `'exit'`), with Mode 1 (`STAFF`) preserving its original `5/7` Split View untouched.
  - Left Status Panel displays push-only WebSocket Bridge status, Arduino COM port, Thermal Printer mode/target, latest auto-printed ticket + CH1 status, error banner, CH1/CH2 Emergency Override buttons, and collapsible *"Input Masuk Manual (Cadangan)"* form.
  - `PARKED_LIST_CHANGED_EVENT` listener silently prepends `detail.transaction` (deduplicated by `id`) without `setIsLoadingParked`, without changing `selectedExitTx`, and without stealing cursor focus.
  - Auto-focuses `#searchExitInput` (`F2`) on mount/mode switch and after completed exit, offline claim, lost ticket, or closing `EmergencyGateModal` in Mode 3; disables `autoFocus` on `#entry-plate-input` in Mode 3.
  - Renders ALL active `vehicles` (`1`–`9`) without `.slice(0, 4)` in the exit vehicle picker grid (both Dispenser Opsi A and `Ubah Jenis`) with `[1–9]` keyboard shortcuts.
  - Primary button displays **"Sudah Dibayar & Buka Portal Keluar [Enter]"** in Mode 3 (supports bare `Enter` when valid and focus is outside inputs/selects/textareas/buttons/links), calls `openExitGate()` immediately after saving `COMPLETED` (online/offline/claim/lost ticket), and keeps payment settled with a prominent Manual Override CH2 action if relay dispatch fails.

## Files Changed
- `src/App.tsx` — Bridge/config listeners, `beforeunload` guard, fail-safe `ENTRY_PRESSED` handler, floating toasts, `onOpenHardwareSettings`, and `lastAutoGateEntry`/`lastAutoGateError` props
- `src/components/EmergencyGateModal.tsx` — New audited CH1/CH2 manual gate override modal
- `src/pages/PosWorkspacePage.tsx` — Mode 3 1-PC Loket layout, silent parked-list update, `F2` auto-focus, `1`–`9` vehicle picker, `Enter` quick confirm, CH2 auto-open & Manual Override shortcut

## Verification
- `npm run typecheck`: ✅ Exit 0 (`tsc --noEmit`)
- `npm run typecheck:functions`: ✅ Exit 0 (`tsc --noEmit -p tsconfig.functions.json`)
- `npm run build`: ✅ Exit 0 (`vite build` + PWA precache 7 entries, `dist/assets/index-DfT2i1UP.js`)
- `npm run test:printer`: ✅ 20/20 passed (0 failed)
- `npm --prefix hardware-bridge test`: ✅ 8/8 passed (0 failed)
- `Select-String -Path "src\App.tsx","src\components\EmergencyGateModal.tsx","src\pages\PosWorkspacePage.tsx" -Pattern "\bany\b"`: ✅ 0 matches

## Notes for Phase Verification (`/verify 17`)
- Manual/E2E browser verification against running `hardware-bridge` + simulator + local D1 should confirm visual layout (`1440px`/`768px`/`390px`), `ENTRY_PRESSED` with HTTP `502` simulator down (confirming zero dangling `PARKED` rows), `OPEN` shift requirement, `beforeunload` prompt, and CH1/CH2 `GATE_OVERRIDE` rows in `exception_audit_logs`.
