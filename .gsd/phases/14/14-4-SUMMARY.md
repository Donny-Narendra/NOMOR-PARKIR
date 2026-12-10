---
phase: 14
plan: 14-4
completed_at: 2026-12-10T15:57:49+07:00
---

# Summary: Plan 14.4 — Konfigurasi Dispenser Lokal, Utilitas Kiosk (Audio/Paper/Gamepad) & Tab Pengaturan

## Results
- 3 tasks completed (`c270e10`, `b4c493d`, `5ba6e00`)
- Zero `any` types and zero `setInterval` API polling across all added and modified files
- `tests/dispenserConfig.test.ts` (5/5 pass), `npm run test:printer` (13/13 pass), `npm run typecheck`, `npm run typecheck:functions`, and `npm run build` all passed (exit code 0)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Buat utilitas `dispenserConfig.ts`, `kioskAudio.ts`, dan unit test `dispenserConfig.test.ts` | `c270e10` | ✅ |
| 2 | Buat komponen Tab Pengaturan `DispenserConfigTab.tsx` dengan Panel Uji Tombol & Denda Hilang | `b4c493d` | ✅ |
| 3 | Integrasikan tab Mode Dispenser di `SettingsPage.tsx` dan QR Preview di `PrinterConfigTab.tsx` | `5ba6e00` | ✅ |

## Deviations Applied
- `[Rule 3 - Blocking]` Node.js v24's built-in `node --test` runner skips files inside `node_modules/` (`Could not find 'node_modules/.cache/dispenserConfig.test.mjs'`), so the bundled `tests/dispenserConfig.test.ts` ESM test artifact was executed from `os.tmpdir()` (matching `scripts/run-printer-tests.mjs`) and cleaned up afterwards; in `tests/dispenserConfig.test.ts`, `globalThis.dispatchEvent` was routed to an in-memory `EventTarget` because Node 24's `globalThis` lacks `addEventListener`.

## Files Changed
- `src/utils/dispenserConfig.ts` — Created strict local-first config helpers (`DISPENSER_CONFIG_STORAGE_KEY`, `LOST_TICKET_FINE_CACHE_KEY`, `DEFAULT_DISPENSER_CONFIG`, `clampCooldownSeconds`, `clampPaperRollCapacity`, `normalizeDispenserConfig`, `loadDispenserConfig`, `saveDispenserConfig` dispatching `CustomEvent('nomor-parkir:dispenser-config-changed')`, `incrementPaperRollUsed`, `resetPaperRollCounter`, `getPaperRollRemaining`, `isPaperRollLow`, `loadCachedLostTicketFine`, `saveCachedLostTicketFine`) stored 100% in `localStorage` with 0 D1 queries.
- `src/utils/kioskAudio.ts` — Created safe lazy-singleton `AudioContext` sound helpers (`playSuccessBeep`, `playTestButtonBeep`, `playErrorBeep`) and Indonesian voice feedback (`speakTicketPrintedPrompt`, `testDispenserVoiceFeedback`) using `window.speechSynthesis` with clean beep fallback.
- `tests/dispenserConfig.test.ts` — Added 5 unit tests covering default config/corrupt JSON fallback, cooldown (`2..10`) & paper capacity (`10..5000`) clamping, `saveDispenserConfig` normalization + `CustomEvent` dispatch, paper roll counter + `< 10%` low-paper threshold + reset, and `lost_ticket_fine` local cache parsing.
- `src/components/settings/DispenserConfigTab.tsx` — Implemented the **Mode Dispenser & Perangkat** tab with operational mode switcher (`STAFF` vs `DISPENSER`), Opsi A / Opsi B locked-vehicle selector (using `getCachedActiveVehicles()` + single mount `refreshVehiclesCacheFromApi()`), cooldown (`2–10s`), audio toggle + **Tes Suara**, dark idle toggle, Paper Roll Counter (`Tersisa X dari Y karcis` + progress bar + **Reset Gulungan Baru**), **Panel Uji Tombol Fisik** (large virtual green lamp, `Enter` / `Spasi` release-required edge detection, USB Arcade Encoder via `navigator.getGamepads()` on `requestAnimationFrame` cleaned up on unmount, `playTestButtonBeep()`, 0 ticket print & 0 API calls), and global `lost_ticket_fine` (`GET/PUT /api/master/settings` on mount for `ADMIN`, read-only for `PETUGAS`/`PENGAWAS`).
- `src/pages/SettingsPage.tsx` — Added 4th horizontal tab `Mode Dispenser & Perangkat` (`SettingsTab = 'vehicles' | 'users' | 'printer' | 'dispenser'`) plus optional `initialTab`, `onDispenserConfigChanged`, and `onOpenDispenserKiosk` props.
- `src/components/settings/PrinterConfigTab.tsx` — Added synchronous 100% offline 6-digit QR Code preview (`buildQrCodeSvgString()`) below the ticket number in the thermal receipt Hero Block (`96px` for `58mm`, `112px` for `80mm`) and updated sample `entryTimeFormatted` to `10/12/26 08.48 WIB`.

## Verification
- `tests/dispenserConfig.test.ts` (bundled via `esbuild` to `os.tmpdir()` and run with `node --test`): ✅ 5/5 passed (0 failed, 0 skipped)
- `npm run test:printer`: ✅ 13/13 passed (0 failed, 0 skipped)
- `npm run typecheck`: ✅ Passed (exit code 0)
- `npm run typecheck:functions`: ✅ Passed (exit code 0)
- `npm run build`: ✅ Passed (`tsc --noEmit && vite build`, exit code 0)
- `Select-String` `\bany\b|setInterval` across all 6 changed files: ✅ 0 `any` types, 0 `setInterval` calls (only 1 comment noting `tanpa setInterval API polling`)

## Deferred
- App-shell wiring of `initialTab`, `onDispenserConfigChanged`, and `onOpenDispenserKiosk` in `src/App.tsx` belongs to Plan `14.5` (Wave 4).
- Live browser visual inspection & responsive layout verification (`390px`, `768px`, `1440px`) and hardware Gamepad API / AudioContext testing belong to Phase 14 verification (`/verify 14`).
