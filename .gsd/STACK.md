# Technology Stack — NOMOR-PARKIR

> Initialized on 2026-12-04 via `/new-project`

## Runtime & Platform

| Technology | Version / Target | Purpose |
|------------|------------------|---------|
| TypeScript | Strict mode (no `any`) | Bahasa utama frontend & backend Cloudflare Pages Functions |
| React + Vite | Latest stable | SPA frontend desktop-first untuk pos parkir |
| Tailwind CSS | v3 / v4 | Utility styling selaras dengan token desain Google Stitch |
| Cloudflare Pages Functions | Workers runtime (`/functions/api/`) | Serverless REST API endpoint dalam TypeScript murni |
| Cloudflare D1 | SQLite (via `wrangler`) | Database relasional utama lokal & produksi |

## Core Technologies

### Frontend & Offline Capabilities
| Feature | Library / Mechanism | Purpose |
|---------|---------------------|---------|
| UI Source of Truth | Google Stitch (`projects/7557117105333144117`) | Referensi layout, komponen, palet warna, dan tipografi |
| Offline Storage & Queue | `Dexie.js` (IndexedDB) | Menyimpan `sync_queue` & transaksi parkir saat internet mati |
| PWA / Service Worker | `vite-plugin-pwa` | Asset caching agar aplikasi tetap terbuka saat offline |
| Network Status UI | `src/components/NetworkStatusBadge.tsx` | Indikator high-contrast status `online` / `offline` / `syncing` & antrean |
| Thermal Printing | WebUSB / WebSerial (ESC/POS) & Browser Print | Cetak karcis `58mm` / `80mm` dari pos parkir |
| Client-side Export | CSV / Excel / PDF generator | Export laporan keuangan dari Dashboard Admin |

### Backend, Auth & Security
| Feature | Library / Mechanism | Purpose |
|---------|---------------------|---------|
| JWT Signing & Verification | `jose` | Autentikasi stateless kompatibel Cloudflare Workers (tanpa `jsonwebtoken`) |
| Session Transport | `HttpOnly` Cookie | Melindungi token JWT dari akses script client-side |
| Password Hashing | Web Crypto API (`PBKDF2` / `SHA-256`) | Hashing & verifikasi password native Workers runtime |
| Role-Based Access Control | Custom Pages Middleware | Pembatasan akses endpoint untuk `ADMIN`, `PENGAWAS`, `PETUGAS` |

## Infrastructure & Design References

| Service | Identifier / Location | Purpose |
|---------|-----------------------|---------|
| GitHub Repository | `https://github.com/Donny-Narendra/NOMOR-PARKIR.git` | Version control & deployment source |
| Hosting & Functions | Cloudflare Pages | Hosting frontend static + `/functions/api/` |
| Relational Database | Cloudflare D1 | Database SQLite serverless (`users`, `vehicle_types`, `shifts`, `parking_transactions`, `monthly_summaries`) |
| Google Stitch Project | `projects/7557117105333144117` | 5 layar UI desktop & Design System `assets/7811041115616443167` |

## Configuration

| Item | Purpose | Location |
|------|---------|----------|
| `wrangler.toml` | Binding D1 database & konfigurasi lokal `wrangler` | Root proyek (dibuat di Phase 1) |
| `JWT_SECRET` | Secret signing key untuk `jose` JWT | `.dev.vars` (lokal) & Cloudflare Pages Secrets (produksi) |
| Thermal Printer Config | Mode cetak, lebar `58mm`/`80mm`, header & footer karcis | `localStorage` / `IndexedDB` browser pos parkir |
