# Architecture Decision Records (ADRs)

## ADR-001: Google Stitch sebagai Source of Truth UI/UX
- **Date**: 2026-12-04
- **Status**: Accepted
- **Context**: Seluruh 5 layar desktop utama aplikasi NOMOR-PARKIR sudah didesain di Google Stitch (`projects/7557117105333144117`) menggunakan `NOMOR-PARKIR Design System` (`assets/7811041115616443167`), dan komponen `src/components/NetworkStatusBadge.tsx` sudah diekstrak.
- **Decision**: Seluruh implementasi React + Tailwind wajib mengikuti layout, nama field, kolom tabel, palet warna high-contrast (`#F8FAFC`, `#FFFFFF`, `#E2E8F0`, `#0F172A`, `#2563EB`, `#16A34A`, `#D97706`, `#DC2626`, `#7C3AED`), tipografi (`Plus Jakarta Sans`, `Inter`, `JetBrains Mono tabular-nums`), dan ergonomis tombol (`44px–48px`) dari Stitch tanpa merombak desain.
- **Consequences**: Konsistensi visual terjamin di seluruh 4 fase; setiap implementasi UI diawali inspeksi artefak HTML/screenshot Stitch terkait.

## ADR-002: Cloudflare Pages Functions & Cloudflare D1 (SQLite)
- **Date**: 2026-12-04
- **Status**: Accepted
- **Context**: Aplikasi membutuhkan deployment ringan, biaya efisien, dan backend TypeScript yang terintegrasi dengan SPA Vite serta database relasional lokal/produksi.
- **Decision**: Menggunakan Cloudflare Pages Functions di `/functions/api/` (TypeScript ketat tanpa `any`) dan Cloudflare D1 (`users`, `vehicle_types`, `shifts`, `parking_transactions`, `monthly_summaries`) yang dijalankan lokal via `wrangler`.
- **Consequences**: Seluruh dependensi backend harus kompatibel dengan Cloudflare Workers runtime (tidak bergantung pada API Node.js yang tidak didukung Workers).

## ADR-003: Autentikasi JWT dengan `jose` + HttpOnly Cookie + Web Crypto API
- **Date**: 2026-12-04
- **Status**: Accepted
- **Context**: Library `jsonwebtoken` dan `bcrypt` native bermasalah di runtime Cloudflare Workers/Pages Functions.
- **Decision**: Menggunakan `jose` untuk signing/verifikasi JWT yang disimpan pada HttpOnly Cookie, serta Web Crypto API (`PBKDF2`/`SHA-256`) untuk password hashing dan verifikasi, dilengkapi middleware RBAC (`ADMIN`, `PENGAWAS`, `PETUGAS`).
- **Consequences**: Keamanan sesi tetap kuat (tahan XSS untuk token), bebas error runtime Workers, dan kompatibel penuh saat lokal maupun produksi.

## ADR-004: Offline-First Queue via `Dexie.js` & Idempotent Batch Sync
- **Date**: 2026-12-04
- **Status**: Accepted
- **Context**: Pos parkir di lokasi wisata sering mengalami koneksi internet yang tidak stabil.
- **Decision**: Menggunakan `vite-plugin-pwa` untuk caching shell aplikasi dan `Dexie.js` (`IndexedDB`) untuk menyimpan antrean transaksi offline (`sync_queue`) dengan `id` UUID v4 yang dibuat di klien, serta endpoint `POST /api/sync/batch` yang bersifat idempoten.
- **Consequences**: Petugas tetap dapat mencatat kendaraan masuk/keluar dan mencetak karcis saat offline tanpa risiko duplikasi data ketika koneksi kembali pulih.
