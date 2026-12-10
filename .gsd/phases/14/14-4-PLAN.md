---
phase: 14
plan: 4
wave: 3
depends_on: ["14.2", "14.3"]
files_modified:
  - src/utils/dispenserConfig.ts
  - src/utils/kioskAudio.ts
  - src/components/settings/DispenserConfigTab.tsx
  - src/components/settings/PrinterConfigTab.tsx
  - src/pages/SettingsPage.tsx
  - tests/dispenserConfig.test.ts
autonomous: true
user_setup: []

must_haves:
  truths:
    - "Pengaturan Mode Dispenser & Perangkat (mode STAFF/DISPENSER, Opsi A/B, kategori terkunci, cooldown 2–10 detik default 4, audio toggle, dark idle mode, kapasitas roll default 600 & paperRollUsed) disimpan 100% lokal per perangkat di localStorage tanpa menyentuh D1."
    - "Tab Pengaturan 'Mode Dispenser & Perangkat' menampilkan Sakelar Mode Operasional, Konfigurasi Dispenser, Penghitung Sisa Kertas ('Tersisa X dari Y karcis' + Reset Gulungan Baru), Panel Uji Tombol Fisik (lampu virtual + bip AudioContext bereaksi ke Enter, Spasi, & USB Arcade Encoder Gamepad API tanpa mencetak kertas), dan Pengaturan Denda Karcis Hilang global (GET/PUT /api/master/settings khusus ADMIN)."
    - "Preview Struk Thermal di PrinterConfigTab.tsx menampilkan QR Code 6 digit tajam secara 100% offline di bawah Hero Block nomor karcis."
    - "Utilitas audio kioskAudio.ts menyediakan bunyi bip sukses, bip uji tombol, bip panjang error (AudioContext), dan ucapan suara Bahasa Indonesia ('Karcis sedang dicetak, silakan diambil') via window.speechSynthesis dengan fallback bersih."
    - "Seluruh halaman Pengaturan tetap responsif tanpa horizontal overflow di Mobile Android (390px), Tablet (768px), dan Desktop (1440px)."
  artifacts:
    - "src/utils/dispenserConfig.ts"
    - "src/utils/kioskAudio.ts"
    - "src/components/settings/DispenserConfigTab.tsx"
    - "tests/dispenserConfig.test.ts"
  key_links:
    - "DispenserConfigTab.tsx memanggil api.settings.get()/update(), getCachedActiveVehicles(), loadDispenserConfig()/saveDispenserConfig(), dan kioskAudio.ts."
    - "PrinterConfigTab.tsx memanggil buildQrCodeSvgString() dari src/utils/qrCodeSvg.ts untuk pratinjau QR 6 digit offline."
    - "SettingsPage.tsx merender tab ke-4 'Mode Dispenser & Perangkat' dan meneruskan callback perubahan mode/buka kiosk."
---

# Plan 14.4: Konfigurasi Dispenser Lokal, Utilitas Kiosk (Audio/Paper/Gamepad) & Tab Pengaturan

<objective>
Membangun lapisan utilitas lokal Kiosk Dispenser (`src/utils/dispenserConfig.ts` untuk `localStorage` & Paper Roll Counter, `src/utils/kioskAudio.ts` untuk `AudioContext` + `speechSynthesis`), menambahkan Tab Pengaturan baru **"Mode Dispenser & Perangkat"** lengkap dengan Panel Uji Tombol Fisik (`Enter`/`Spasi`/USB Arcade Encoder via Gamepad API) dan Pengaturan Denda Karcis Hilang global, serta menambahkan QR Code 6 digit offline pada Preview Struk di `PrinterConfigTab.tsx`.

Purpose: Memungkinkan admin/teknisi mengonfigurasi setiap perangkat secara mandiri (Pos Petugas vs Mesin Dispenser Opsi A/B) dan menguji tombol arcade USB/audio tanpa membuang kertas karcis sebelum mengaktifkan layar penuh Kiosk Dispenser di Wave 4.
Output: Utilitas `dispenserConfig.ts` & `kioskAudio.ts`, unit test `tests/dispenserConfig.test.ts`, komponen `DispenserConfigTab.tsx`, pembaruan `SettingsPage.tsx` dan `PrinterConfigTab.tsx`.
</objective>

<context>
Load for context:
- `.gsd/ROADMAP.md`
- `src/types/domain.ts`
- `src/lib/api.ts`
- `src/lib/vehicleCache.ts`
- `src/utils/qrCodeSvg.ts`
- `src/pages/SettingsPage.tsx`
- `src/components/settings/PrinterConfigTab.tsx`
</context>

<tasks>

<task type="auto">
  <name>Buat utilitas dispenserConfig.ts, kioskAudio.ts, dan unit test dispenserConfig.test.ts</name>
  <files>
    src/utils/dispenserConfig.ts
    src/utils/kioskAudio.ts
    tests/dispenserConfig.test.ts
  </files>
  <action>
    1. **Buat `src/utils/dispenserConfig.ts`** (strict TypeScript, 0 `any`, 100% lokal `localStorage` — 0 query D1):
       - Konstanta:
         - `DISPENSER_CONFIG_STORAGE_KEY = 'nomor_parkir_dispenser_config'`
         - `LOST_TICKET_FINE_CACHE_KEY = 'nomor_parkir_lost_ticket_fine_cache'` (cache lokal ringan untuk mode offline Kiosk Dispenser)
         - `DEFAULT_DISPENSER_CONFIG: DispenserDeviceConfig`:
           - `deviceMode: 'STAFF'`
           - `laneMode: 'OPTION_A_GENERAL'`
           - `lockedVehicleTypeId: null`
           - `cooldownSeconds: 4` (clamp rentang `2`–`10`)
           - `audioEnabled: true`
           - `darkIdleMode: true`
           - `paperRollCapacity: 600` (minimum `10`, maksimum `5000`)
           - `paperRollUsed: 0` (minimum `0`)
       - Fungsi murni & storage helpers:
         - `clampCooldownSeconds(value: number): number` (clamp integer `2..10`, fallback `4`)
         - `clampPaperRollCapacity(value: number): number` (clamp integer `10..5000`, fallback `600`)
         - `loadDispenserConfig(): DispenserDeviceConfig` (tahan JSON rusak / SSR `globalThis.localStorage`)
         - `saveDispenserConfig(config: DispenserDeviceConfig): DispenserDeviceConfig` (menormalisasi nilai clamp, simpan ke `localStorage`, dispatch `CustomEvent('nomor-parkir:dispenser-config-changed')`)
         - `incrementPaperRollUsed(delta = 1): DispenserDeviceConfig`
         - `resetPaperRollCounter(): DispenserDeviceConfig` (set `paperRollUsed = 0`)
         - `getPaperRollRemaining(config: Pick<DispenserDeviceConfig, 'paperRollCapacity' | 'paperRollUsed'>): number` (`Math.max(0, capacity - used)`)
         - `isPaperRollLow(config: Pick<DispenserDeviceConfig, 'paperRollCapacity' | 'paperRollUsed'>): boolean` (`remaining / capacity < 0.1`, yaitu sisa `< 10%`)
         - `loadCachedLostTicketFine(): number` & `saveCachedLostTicketFine(fine: number): void`

    2. **Buat `src/utils/kioskAudio.ts`** (strict TypeScript, 0 `any`):
       - Kelola singleton `AudioContext` aman (lazy init + `resume()` jika `suspended`, tangani browser tanpa `AudioContext` secara aman tanpa throw).
       - `playSuccessBeep(): void`: nada bip konfirmasi jernih (~880Hz, 120ms, sine/triangle lembut).
       - `playTestButtonBeep(): void`: nada bip singkat (~1046Hz, 90ms) untuk Panel Uji Tombol Fisik.
       - `playErrorBeep(): void`: nada peringatan panjang berbeda (dua pulsa rendah ~280Hz x 350ms sawtooth/square teredam) saat cetak gagal/printer terputus.
       - `speakTicketPrintedPrompt(enabled: boolean): void`:
         - Jika `!enabled`, return langsung.
         - Bunyikan `playSuccessBeep()`.
         - Jika `typeof window !== 'undefined' && 'speechSynthesis' in window`:
           - Cancel antrean bicara lama (`speechSynthesis.cancel()`), buat `SpeechSynthesisUtterance('Karcis sedang dicetak, silakan diambil')`, set `lang = 'id-ID'`, `rate = 1.0`.
           - Cari voice Bahasa Indonesia (`voice.lang.toLowerCase().startsWith('id')`); jika ada, set `utterance.voice`; jika tidak ada voice ID di browser/OS, tetap aman karena `playSuccessBeep()` sudah menjadi fallback bersih (atau coba `speak` jika voice default tersedia tanpa error).
       - `testDispenserVoiceFeedback(): void`: memanggil `speakTicketPrintedPrompt(true)` untuk tombol **"Tes Suara"** di halaman Pengaturan.

    3. **Buat unit test `tests/dispenserConfig.test.ts`** (pakai `node:test` & `node:assert/strict` seperti `tests/parkingDuration.test.ts`):
       - Uji default config (`STAFF`, `OPTION_A_GENERAL`, `cooldownSeconds: 4`, `audioEnabled: true`, `paperRollCapacity: 600`, `paperRollUsed: 0`).
       - Uji clamping cooldown (`0 -> 2`, `15 -> 10`, `5 -> 5`) dan kapasitas kertas.
       - Uji `incrementPaperRollUsed`, `getPaperRollRemaining`, `isPaperRollLow` (tepat di batas 10% vs `< 10%`, misal sisa 60/600 = `false`, sisa 59/600 = `true`), dan `resetPaperRollCounter`.

    AVOID: Menyimpan konfigurasi perangkat (`deviceMode`, `paperRollUsed`, `audioEnabled`, `darkIdleMode`) ke database D1 karena setiap perangkat (Pos Petugas vs Dispenser Jalur Motor vs Dispenser Umum) wajib punya pengaturan independen di `localStorage` dan 0 biaya kuota D1.
  </action>
  <verify>
    node -e "import('esbuild').then(async ({build}) => { const out = 'node_modules/.cache/dispenserConfig.test.mjs'; await build({ entryPoints: ['tests/dispenserConfig.test.ts'], outfile: out, bundle: true, platform: 'node', format: 'esm', target: 'node20' }); const { execFileSync } = await import('node:child_process'); execFileSync(process.execPath, ['--test', out], { stdio: 'inherit' }); })"
    npm run typecheck
  </verify>
  <done>
    `src/utils/dispenserConfig.ts` dan `src/utils/kioskAudio.ts` selesai, seluruh unit test `tests/dispenserConfig.test.ts` PASS, dan `npm run typecheck` exit code 0.
  </done>
</task>

<task type="auto">
  <name>Buat komponen Tab Pengaturan DispenserConfigTab.tsx dengan Panel Uji Tombol & Denda Hilang</name>
  <files>
    src/components/settings/DispenserConfigTab.tsx
  </files>
  <action>
    Buat `src/components/settings/DispenserConfigTab.tsx` selaras Design System NOMOR-PARKIR (Slate `#F8FAFC` / `#0F172A`, Primary Blue `#2563EB`, Warning Amber `#D97706`, Danger Red `#DC2626`, JetBrains Mono untuk angka/nominal, target sentuh minimal `min-h-[44px]`/`min-h-[48px]`, responsif `390px`–`1440px` tanpa horizontal overflow):

    Props:
    ```ts
    interface DispenserConfigTabProps {
      userRole: UserRole;
      onConfigSaved?: (config: DispenserDeviceConfig) => void;
      onOpenDispenserKiosk?: () => void;
    }
    ```

    Bagian wajib di dalam `DispenserConfigTab`:
    1. **Sakelar Mode Operasional Perangkat (Lokal Perangkat Ini)**:
       - Radio card 2 kolom (`grid-cols-1 md:grid-cols-2 gap-3`):
         - **"Mode Petugas (Pos Manual / Jemput Bola)"** (`deviceMode = 'STAFF'`)
         - **"Mode Dispenser Mandiri (Push Button)"** (`deviceMode = 'DISPENSER'`)
       - Jika `deviceMode === 'DISPENSER'`, tampilkan tombol aksi cepat **"Buka Layar Kiosk Dispenser Sekarang"** (`onOpenDispenserKiosk`) agar petugas langsung masuk mode layar penuh setelah menyimpan.
    2. **Konfigurasi Dispenser (tampil saat `deviceMode === 'DISPENSER'`)**:
       - **Tipe Jalur Dispenser**:
         - *Opsi A — 1 Tombol Umum* (`OPTION_A_GENERAL`): Jenis kendaraan & tarif ditentukan petugas di Pintu Keluar.
         - *Opsi B — Jalur Terpisah Terkunci* (`OPTION_B_LOCKED`): Tampilkan dropdown kategori aktif dari Master Tarif (`getCachedActiveVehicles()` + refresh 1x `refreshVehiclesCacheFromApi()` jika online — tanpa polling!). Validasi wajib pilih kategori saat menyimpan Opsi B.
       - **Jeda Anti-Spam (Cooldown)**: Input angka `2–10` detik (default `4` detik, `inputMode="numeric"`).
       - **Suara Panduan (Audio Feedback)**: Toggle aktif/nonaktif (default Aktif) + tombol **"Tes Suara"** (`testDispenserVoiceFeedback()`).
       - **Mode Layar Gelap (Dark Idle Mode)**: Toggle aktif/nonaktif untuk menghemat daya & mengurangi panas perangkat di dalam boks dispenser.
       - **Penghitung Sisa Kertas (Paper Roll Counter)**:
         - Input kapasitas per gulungan (default `600` karcis untuk roll 80x80mm).
         - Indikator sisa real-time (`Tersisa {remaining} dari {capacity} karcis`) dengan progress bar warna Hijau (`>= 20%`), Amber (`10%–20%`), atau Merah (`< 10%`).
         - Tombol **"Reset Gulungan Baru"** yang mereset `paperRollUsed` ke `0` langsung ke `localStorage` dengan notifikasi konfirmasi.
       - **Panel Uji Tombol Fisik (Tanpa Cetak Kertas)**:
         - Kartu interaktif dengan toggle/fokus aktif (atau aktif otomatis selama tab ini terbuka bila tidak sedang mengetik di `<input>`/`<select>`/`<textarea>`) dilengkapi:
           - Indikator lampu virtual besar (berubah menyala Hijau terang + efek pulse saat tombol terdeteksi ditekan, kembali redup saat dilepas).
           - Label sumber input terakhir yang terdeteksi (`Keyboard: Enter`, `Keyboard: Spasi`, atau `USB Arcade Encoder: Tombol #N`) + penghitung jumlah tekan uji.
           - Memanggil `playTestButtonBeep()` (`AudioContext`) setiap kali edge press baru terdeteksi (abaikan `event.repeat`, wajib lepas sebelum bunyi lagi) — **0 cetak kertas, 0 API call**.
           - Mendukung **Gamepad API (`navigator.getGamepads()`)** melalui `requestAnimationFrame` selama komponen terpasang (dibersihkan via `cancelAnimationFrame` saat unmount) serta menampilkan status gamepad terhubung (misal nama USB Arcade Encoder atau *"Belum ada USB Gamepad terdeteksi — tekan tombol arcade atau gunakan Enter/Spasi"*).
    3. **Pengaturan Global Denda Karcis Hilang (Cloudflare D1 `app_settings`)**:
       - Muat 1x saat mount via `api.settings.get()` (dengan fallback `loadCachedLostTicketFine()` saat offline; simpan hasil ke cache lokal).
       - Tampilkan input nominal Rupiah (`inputMode="numeric"`, font `font-mono-tabular`, default `0` berarti tanpa nominal denda tercetak).
       - Untuk `userRole === 'ADMIN'`: tombol **"Simpan Denda Global"** memanggil `api.settings.update({ lost_ticket_fine })` dan memperbarui cache lokal + feedback toast.
       - Untuk `PETUGAS` & `PENGAWAS`: tampilkan info read-only bahwa hanya Administrator yang dapat mengubah denda global.

    AVOID: Menambahkan `setInterval` yang memanggil API (zero API polling!). Gunakan hanya 1x fetch saat mount dan `requestAnimationFrame` lokal murni untuk Gamepad API yang langsung di-cancel saat unmount.
  </action>
  <verify>
    npm run typecheck
  </verify>
  <done>
    `DispenserConfigTab.tsx` terkompilasi bersih dengan seluruh kontrol konfigurasi dispenser, Paper Roll Counter, Panel Uji Tombol Fisik (Keyboard + Gamepad API), dan Pengaturan Denda Karcis Hilang global.
  </done>
</task>

<task type="auto">
  <name>Integrasikan tab Mode Dispenser di SettingsPage.tsx dan QR Preview di PrinterConfigTab.tsx</name>
  <files>
    src/pages/SettingsPage.tsx
    src/components/settings/PrinterConfigTab.tsx
  </files>
  <action>
    1. **Perbarui `src/pages/SettingsPage.tsx`**:
       - Perluas `SettingsTab = 'vehicles' | 'users' | 'printer' | 'dispenser'`.
       - Tambahkan item ke `TABS`: `{ id: 'dispenser', label: 'Mode Dispenser & Perangkat' }`.
       - Tambahkan prop opsional di `SettingsPageProps`:
         - `initialTab?: SettingsTab` (agar ketika admin keluar dari layar Kiosk Dispenser lewat `Ctrl+Shift+S` atau klik pojok 3x, halaman Pengaturan langsung membuka tab `'dispenser'`).
         - `onDispenserConfigChanged?: (config: DispenserDeviceConfig) => void`
         - `onOpenDispenserKiosk?: () => void`
       - Sinkronkan `activeTab` bila `initialTab` berubah dan render `<DispenserConfigTab userRole={userRole} onConfigSaved={onDispenserConfigChanged} onOpenDispenserKiosk={onOpenDispenserKiosk} />`.
       - Pastikan tab horizontal tetap rapi di mobile (`overflow-x-auto whitespace-nowrap`).

    2. **Perbarui `src/components/settings/PrinterConfigTab.tsx`**:
       - Import `buildQrCodeSvgString` dari `../../utils/qrCodeSvg`.
       - Di bagian **Preview Struk Thermal** tepat di bawah `<p>{sampleTicket.ticketNumber}</p>` (dalam Hero Block sebelum garis penutup), tampilkan QR Code 6 digit tajam 100% offline (`useMemo(() => buildQrCodeSvgString(sampleTicket.ticketNumber, config.paperWidth === '80mm' ? 112 : 96), [sampleTicket.ticketNumber, config.paperWidth])`) di dalam container putih rata tengah (`<div className="mt-2.5 flex justify-center" dangerouslySetInnerHTML={{ __html: previewQrSvg }} />`).
       - Perbarui contoh `entryTimeFormatted` pada `SAMPLE_TICKET_BASE` memakai format `DD/MM/YY HH.mm WIB` (misal `'10/12/26 08.48 WIB'`).

    AVOID: Menggunakan `dangerouslySetInnerHTML` dari input user mentah; `buildQrCodeSvgString` hanya menghasilkan elemen `<svg><rect/><path/></svg>` yang sudah di-escape dari nomor 6 digit murni `sampleTicket.ticketNumber`.
  </action>
  <verify>
    npm run typecheck
    npm run build
  </verify>
  <done>
    Tab "Mode Dispenser & Perangkat" tampil di `SettingsPage.tsx`, QR Code 6 digit offline tampil di Preview Struk `PrinterConfigTab.tsx`, serta `npm run typecheck` dan `npm run build` lulus.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] Unit test `tests/dispenserConfig.test.ts` lulus 100%
- [ ] `npm run typecheck` dan `npm run build` exit code 0 (0 tipe `any`)
- [ ] Tidak ada `setInterval` yang melakukan `fetch` / API polling di `DispenserConfigTab.tsx` maupun `dispenserConfig.ts`
- [ ] Preview Struk di `PrinterConfigTab.tsx` merender QR Code 6 digit offline tanpa panggilan jaringan eksternal
</verification>

<success_criteria>
- [ ] All 3 tasks verified
- [ ] All must-haves confirmed
</success_criteria>
