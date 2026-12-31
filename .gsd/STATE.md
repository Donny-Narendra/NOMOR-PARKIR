---
updated: 2026-12-31T18:40:00+07:00
---

# Project State

## Current Position

**Milestone:** v1.0
**Phase:** 16 - Local Hardware Bridge & TCP 9100 Simulator (Dual Printer Mode: USB Thermal & LAN Thermal)
**Status:** Planned (4 plans across 3 waves — ready for execution)
**Plan:** 16.1 – 16.4 created (`.gsd/phases/16/16-1-PLAN.md` – `16-4-PLAN.md`)

## Last Action

Menambahkan **Phase 16: Local Hardware Bridge & TCP 9100 Simulator (Dual Printer Mode: USB Thermal & LAN Thermal)** ke `.gsd/ROADMAP.md` dan menyusun 4 rencana eksekusi standar GSD (`16-1-PLAN.md` hingga `16-4-PLAN.md`) dalam 3 wave paralel yang terisolasi penuh di folder `hardware-bridge/`.

## Next Steps

1. Jalankan `/execute 16` untuk mengeksekusi Wave 1 (`16-1`), Wave 2 (`16-2`, `16-3`), dan Wave 3 (`16-4`).
2. Jalankan `/verify 16` untuk verifikasi independen build root (`npm run typecheck`, `npm run build`), instalasi `hardware-bridge/`, dan seluruh skenario `npm test`.

## Active Decisions

| Decision | Choice | Made | Affects |
|----------|--------|------|---------|
| UI/UX Source of Truth | Google Stitch (`projects/7557117105333144117`) + `NetworkStatusBadge.tsx` | 2026-12-04 | All Phases |
| Backend & DB | Cloudflare Pages Functions (`/functions/api/`) + D1 SQLite | 2026-12-04 | Phase 1-4 |
| Auth & Hashing | `jose` JWT + HttpOnly Cookie + Web Crypto PBKDF2/SHA-256 | 2026-12-04 | Phase 1-4 |
| Offline Persistence | `vite-plugin-pwa` + `Dexie.js` (`sync_queue`) + UUID v4 idempotent sync | 2026-12-04 | Phase 2-3 |
| Responsive Strategy | Mobile Bottom Nav + Card Lists (`< md`), Tablet mini-sidebar (`64px`), Desktop Split View (`lg:`) | 2026-12-04 | Phase 5 |
| Android Bluetooth Print | RawBT URI bridge (`rawbt:base64,...`) + pure ESC/POS builder (`58mm`/`80mm`), 100% offline | 2026-12-04 | Phase 6 |

## Blockers

None

## Concerns

None

## Session Context

- `npm run typecheck`, `npm run typecheck:functions`, `npm run build`, `npm run test:printer` (13/13), dan unit regression tests (17/17) lulus (exit code 0) dengan 0 tipe `any`.
- Phase 15 terverifikasi **20/20 must-haves PASS** di `.gsd/phases/15/VERIFICATION.md` (termasuk uji empiris D1 lokal `wrangler` & Chrome CDP `1440px`/`768px`/`390px` + 61s idle 0 API polling).
- Migrasi D1 lokal `0008_hybrid_dispenser_support.sql` telah diterapkan ke `nomor-parkir-db` (`--local`).
- Phase 14 terverifikasi 25/25 must-haves di `.gsd/phases/14/VERIFICATION.md` (`npm run typecheck`, `npm run typecheck:functions`, `npm run build`, `npm run test:printer`, `tests/dispenserConfig.test.ts`, dan uji API D1 lokal PASS).
