---
phase: 3
plan: 1
wave: 1
depends_on: []
gap_closure: false
---

# Plan 3.1: PWA (vite-plugin-pwa) & IndexedDB Local Store (Dexie.js)

## Objective
Mengaktifkan kapabilitas Progressive Web App (`vite-plugin-pwa`) agar shell aplikasi NOMOR-PARKIR tetap berjalan saat internet di pos parkir terputus, serta membangun store lokal `IndexedDB` menggunakan `Dexie.js` (`sync_queue`, `cached_vehicles`, `local_parked`) dengan tipe TypeScript ketat.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `package.json`
- `vite.config.ts`
- `src/types/domain.ts`

## Tasks

<task type="auto">
  <name>Install & Konfigurasi vite-plugin-pwa + Dexie.js</name>
  <files>
    package.json
    vite.config.ts
    public/icon.svg
    index.html
  </files>
  <action>
    Install `dexie` dan `vite-plugin-pwa`, lalu konfigurasi manifest PWA serta strategi Workbox caching agar API `/api/*` selalu NetworkOnly dan aset statis ter-cache offline.

    Steps:
    1. Tambahkan `dexie` (dependencies) dan `vite-plugin-pwa` (devDependencies) di `package.json` dan jalankan `npm install`.
    2. Buat ikon SVG minimalis `public/icon.svg` untuk aplikasi NOMOR-PARKIR (ikon P biru `#2563EB`) dan referensikan di `index.html`.
    3. Konfigurasi `VitePWA` di `vite.config.ts`: `registerType: 'autoUpdate'`, manifest Bahasa Indonesia (`NOMOR-PARKIR`, `theme_color: '#2563EB'`, `background_color: '#F8FAFC'`), serta `workbox.runtimeCaching` dengan handler `NetworkOnly` untuk `^\/api\/.*`.

    AVOID: Meng-cache response mutasi `/api/*` di Service Worker karena transaksi offline dikelola secara eksplisit oleh `Dexie.js`.
    USE: `NetworkOnly` untuk `/api/*` dan precaching untuk aset HTML/JS/CSS.
  </action>
  <verify>
    npm install; npm run build; Test-Path dist\sw.js; Test-Path dist\manifest.webmanifest
  </verify>
  <done>
    `npm run build` exit code 0 dan menghasilkan `dist/sw.js` serta `dist/manifest.webmanifest`.
  </done>
</task>

<task type="auto">
  <name>Skema Dexie.js (sync_queue, cached_vehicles, local_parked) & Sync Types</name>
  <files>
    src/types/domain.ts
    src/db/offlineDb.ts
  </files>
  <action>
    Tambahkan kontrak tipe sinkronisasi offline dan implementasikan kelas database `Dexie.js` tanpa tipe `any`.

    Steps:
    1. Pada `src/types/domain.ts`, tambahkan tipe: `SyncOperationType` (`'PARKING_ENTRY' | 'PARKING_EXIT'`), `SyncQueueItem`, `SyncBatchPayload`, dan `SyncBatchResponse`.
    2. Buat `src/db/offlineDb.ts` mendefinisikan `NomorParkirOfflineDb extends Dexie` (versi 1) dengan tabel:
       - `sync_queue`: `++localId, idempotencyKey, operation, createdAt`
       - `cached_vehicles`: `id, shortcut_key, is_active`
       - `local_parked`: `id, ticket_number, plate_number, entry_time`

    AVOID: Menggunakan tipe `any` pada payload antrean Dexie.
    USE: Discriminated union atau interface payload terketik ketat (`ParkingEntrySyncPayload | ParkingExitSyncPayload`).
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `src/db/offlineDb.ts` dan `src/types/domain.ts` terkompilasi bersih dengan `npm run typecheck`.
  </done>
</task>

## Must-Haves
- [ ] `vite-plugin-pwa` menghasilkan Service Worker (`dist/sw.js`) dan Web App Manifest.
- [ ] `Dexie.js` (`NomorParkirOfflineDb`) siap menyimpan antrean sinkronisasi dan cache offline pos parkir.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run typecheck` dan `npm run build` exit code 0
