---
phase: 14
plan: 14-5
completed_at: 2026-12-10T16:03:14+07:00
---

# Summary: Plan 14.5 — Halaman Kiosk Dispenser (`/dispenser`), Auto-Open Shift, Input Safeguards & Integrasi Routing

## Results
- 3 tasks completed (`70fef37`, `63ff08e`, `76edcf8`)
- Strict TypeScript (`0` `any` types in `src/pages/DispenserKioskPage.tsx` and `src/App.tsx`)
- Zero `setInterval` API polling (`setInterval` is used solely inside `startCooldown` during active cooldown and cleared immediately when remaining time hits `0`)
- `npm run typecheck`, `npm run typecheck:functions`, `npm run build`, and `npm run test:printer` (13/13 passed) all exited with code 0

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Bangun halaman layar penuh `DispenserKioskPage.tsx` dengan Auto-Open Shift & Dark Idle UI | `70fef37` | ✅ |
| 2 | Implementasikan Input Multi-Sumber, Release-Required Lock, Wake Lock, Audio & Alur Cetak Hybrid | `63ff08e` | ✅ |
| 3 | Integrasikan routing Kiosk Dispenser (`/dispenser` & mode otomatis) di `src/App.tsx` | `76edcf8` | ✅ |

## Deviations Applied
None — executed as planned.

## Files Changed
- `src/pages/DispenserKioskPage.tsx` — Created full-screen Kiosk Dispenser page (`DispenserKioskPage`, `DispenserKioskPageProps`) featuring:
  - **Auto-Open Shift (`Rp 0`)**: `ensureActiveShift()` guarded by `openingShiftPromiseRef` (online via `api.shifts.open({ opening_cash: 0 })` handling `409 Conflict` `err.activeShift`; offline/network fallback via UUID v4 shift in `offlineDb.local_active_shift` + `SHIFT_OPEN` in `offlineDb.sync_queue` + `onQueueChanged()`).
  - **Minimal Initial Load**: 1x mount load of `loadDispenserConfig()`, `DISPENSER_CONFIG_CHANGED_EVENT` listener, `getCachedActiveVehicles()` / `refreshVehiclesCacheFromApi()`, and `loadCachedLostTicketFine()` + 1x `api.settings.get()` when online.
  - **Dark Idle & High-Contrast UI**: `bg-[#020617] text-[#F8FAFC]` when `config.darkIdleMode` is enabled, top bar showing `venueName`, online/offline + `pendingSyncCount` badge, `lastTicketNumber` (`font-mono-tabular`), paper roll low warning badge (`< 10%` amber, `< 5%` or `0` red via `getPaperSeverity`), hidden `48x48px` top-right corner hotspot requiring 3x clicks/taps within 2 seconds (`handleCornerSecretTap`), and giant touch button `"TEKAN UNTUK AMBIL KARCIS"` with Opsi A (`JALUR UMUM`) / Opsi B (`KHUSUS <VEHICLE>`) indicators, printing status, cooldown countdown (`SIAP DALAM X DETIK...` + progress bar), and prominent red print-error banner.
  - **Input Safeguards & Hardware Support**: Screen Wake Lock API (`WakeLockSentinelLike`, `navigator.wakeLock.request('screen')` with `visibilitychange` re-acquire and unmount release), multi-source inputs (Touch/Click, Keyboard `Enter`/`Space` ignoring `event.repeat` via `keyboardHeldRef` Release-Required Lock, Gamepad API via `requestAnimationFrame` with `gamepadWasPressedRef` Release-Required Lock), hidden exit shortcut `Ctrl+Shift+S` (ignoring inputs/`[data-kiosk-ignore-hotkey="true"]`), hybrid `PARKING_ENTRY` (`entry_source: 'DISPENSER'`, `plate_number: null`, `vehicle_type_id`, online D1 + `offlineDb.local_parked` fallback + `sync_queue`), `printParkingTicket(...)` (`formatEntryDateTimeWib2DigitYear`), `speakTicketPrintedPrompt(config.audioEnabled)`, `playErrorBeep()`, `incrementPaperRollUsed(1)`, and `startCooldown(config.cooldownSeconds)`.
- `src/App.tsx` — Integrated Kiosk Dispenser routing into `AuthenticatedWorkspace`:
  - Initializes `dispenserConfig` from `loadDispenserConfig()` and `isKioskScreenActive` from `window.location.pathname === '/dispenser' || dispenserConfig.deviceMode === 'DISPENSER'`.
  - Renders `<DispenserKioskPage />` full-screen without `AppShell` when `isKioskScreenActive` is `true`, keeping `useOfflineSync` active and showing the shared `ReauthAlertBanner` (`data-kiosk-ignore-hotkey="true"`) when `needsReauth` is `true`.
  - Syncs `window.history.replaceState` between `/dispenser` and `/` via `handleOpenDispenserKiosk` and `handleExitKioskToSettings` (redirecting to `SettingsPage` tab `'dispenser'`), adds a quick return banner inside `AppShell` when `dispenserConfig.deviceMode === 'DISPENSER'`, guards `syncActiveShift` against overwriting concurrently opened shifts via `shiftUpdateSeqRef`, and preserves 100% backward compatibility for `STAFF` mode.

## Verification
- `npm run typecheck` (`tsc --noEmit`): ✅ Passed (exit code 0)
- `npm run typecheck:functions` (`tsc --noEmit -p tsconfig.functions.json`): ✅ Passed (exit code 0)
- `npm run build` (`tsc --noEmit && vite build`): ✅ Passed (exit code 0)
- `npm run test:printer`: ✅ 13/13 passed (0 failed, 0 skipped)
- `Select-String -Path "src/pages/DispenserKioskPage.tsx","src/App.tsx" -Pattern "\bany\b"`: ✅ 0 matches
- `Select-String -Path "src/pages/DispenserKioskPage.tsx" -Pattern "setInterval"`: ✅ Only cooldown countdown timer inside `startCooldown` (clears immediately at `0`), 0 API polling timers

## Deferred
- Live browser visual/interactive verification (`wrangler pages dev dist` or `vite preview`: full-screen Kiosk UI, 3-second Enter hold test, 60-second idle Network tab 0-polling check, `Ctrl+Shift+S` / 3x corner click exit, and STAFF mode regression check) is ready for `/verify 14`.
