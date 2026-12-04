---
phase: 3
plan: 3
wave: 3
depends_on: ["3.2"]
gap_closure: false
---

# Plan 3.3: Hook useOfflineSync, Binding NetworkStatusBadge.tsx & Offline Pos Workspace

## Objective
Menghubungkan komponen [NetworkStatusBadge.tsx](file:///c:/NOMOR-PARKIR/NOMOR-PARKIR/src/components/NetworkStatusBadge.tsx) di Top Header Bar ke hook `useOfflineSync` dan antrean `Dexie.js`, serta mengaktifkan fallback offline & sinkronisasi otomatis pada `PosWorkspacePage.tsx`.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `src/components/NetworkStatusBadge.tsx`
- `src/db/offlineDb.ts`
- `src/components/layout/AppShell.tsx`
- `src/pages/PosWorkspacePage.tsx`
- `src/App.tsx`

## Tasks

<task type="auto">
  <name>Hook useOfflineSync & Binding ke NetworkStatusBadge.tsx di AppShell</name>
  <files>
    src/hooks/useOfflineSync.ts
    src/components/layout/AppShell.tsx
    src/App.tsx
  </files>
  <action>
    Bangun `useOfflineSync` dan hubungkan ke `NetworkStatusBadge` pada `AppShell` tanpa mengubah kontrak atau file `src/components/NetworkStatusBadge.tsx`.

    Steps:
    1. Buat `src/hooks/useOfflineSync.ts`:
       - Memantau `window` event `online` / `offline` dan menghitung jumlah item `sync_queue` di `offlineDb` secara reaktif (`liveQuery` atau polling/event refresh).
       - Mengekspos `{ status, pendingCount, isOnline, syncNow, refreshQueueCount, lastSyncAt }`.
       - Saat event `online` terpicu (atau saat `syncNow()` dipanggil manual dari klik `NetworkStatusBadge`) dan `pendingCount > 0`, kirim batch ke `api.sync.batch()`, hapus item yang berhasil dari `sync_queue`, panggil callback `onSynced(activeShift)`, serta ubah `status` menjadi `'syncing'` selama proses.
    2. Perbarui `src/components/layout/AppShell.tsx` agar menerima `networkStatus`, `pendingSyncCount`, dan `onManualSync` lalu meneruskannya langsung ke `<NetworkStatusBadge status={networkStatus} pendingCount={pendingSyncCount} onManualSync={onManualSync} />`.
    3. Hubungkan `useOfflineSync` di `src/App.tsx` dengan `AppShell` dan `PosWorkspacePage`.

    AVOID: Memodifikasi isi atau props interface `src/components/NetworkStatusBadge.tsx`.
    USE: Props `status`, `pendingCount`, dan `onManualSync` yang sudah disediakan oleh `NetworkStatusBadge.tsx`.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `NetworkStatusBadge.tsx` di Top Header Bar menampilkan status `online`/`offline`/`syncing` serta jumlah antrean Dexie secara live dan dapat memicu sinkronisasi manual saat diklik.
  </done>
</task>

<task type="auto">
  <name>Integrasi Offline Fallback & Auto-Sync di PosWorkspacePage</name>
  <files>
    src/pages/PosWorkspacePage.tsx
  </files>
  <action>
    Aktifkan pencatatan entry/exit tetap berjalan mulus saat offline di `PosWorkspacePage.tsx`.

    Steps:
    1. Saat fetch awal berhasil (online), simpan daftar `vehicle_types` aktif ke `offlineDb.cached_vehicles` dan daftar transaksi `PARKED` ke `offlineDb.local_parked`.
    2. Jika browser offline atau request jaringan gagal (`TypeError` / network failure):
       - Muat kendaraan & daftar `SEDANG PARKIR` dari `offlineDb`.
       - Pada Entry: buat UUID v4 di klien (`crypto.randomUUID()`), nomor karcis sementara `PK-OFF-XXXX`, simpan ke `offlineDb.local_parked` dan masukkan operasi `PARKING_ENTRY` ke `offlineDb.sync_queue`, tetap cetak karcis thermal, lalu panggil `onQueueChanged()`.
       - Pada Exit: perbarui status di `offlineDb.local_parked` (hapus dari daftar parkir lokal) dan masukkan operasi `PARKING_EXIT` ke `offlineDb.sync_queue`, lalu panggil `onQueueChanged()`.
    3. Saat `lastSyncAt` berubah (sync selesai), muat ulang daftar `SEDANG PARKIR` dari server agar data sinkron.

    AVOID: Memblokir petugas mencetak karcis masuk atau menyelesaikan pembayaran saat internet mati.
    USE: Fallback ke `offlineDb` pada kegagalan jaringan dan antrean UUID v4 yang idempoten.
  </action>
  <verify>
    npm run typecheck; npm run typecheck:functions; npm run build; Test-Path dist\sw.js; Get-ChildItem -Path src,functions -Recurse -Include *.ts,*.tsx | Select-String -Pattern ":\s*any\b|\bas\s+any\b"
  </verify>
  <done>
    `npm run typecheck`, `npm run typecheck:functions`, dan `npm run build` lulus (exit code 0), `dist/sw.js` tersedia, 0 tipe `any`, dan alur pos parkir bekerja online maupun offline.
  </done>
</task>

## Must-Haves
- [ ] `NetworkStatusBadge.tsx` terhubung ke `useOfflineSync` dan `Dexie.js` `sync_queue`.
- [ ] Pos parkir tetap mencatat Entry/Exit dan mencetak karcis saat offline, lalu sinkron otomatis saat online kembali.

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] `npm run build` sukses dengan `dist/sw.js` dan zero `any`
