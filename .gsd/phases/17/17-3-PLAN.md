---
phase: 17
plan: 3
wave: 2
depends_on:
  - 17-2
files_modified:
  - src/services/hardwareBridgeClient.ts
  - src/lib/hardwareBridge.ts
  - src/utils/escposBuilder.ts
  - src/lib/thermalEscPos.ts
  - src/lib/printer.ts
  - src/utils/dispenserConfig.ts
  - src/utils/devicePrefix.ts
  - tests/escposRawbt.test.ts
  - tests/dispenserConfig.test.ts
autonomous: true
user_setup: []

must_haves:
  truths:
    - "src/services/hardwareBridgeClient.ts mengelola koneksi WebSocket ke ws://127.0.0.1:3001 (dikonversi otomatis dari URL HTTP Bridge) dengan auto-reconnect tiap 3 detik saat mode AUTO_GATE_BRIDGE atau printer HARDWARE_BRIDGE aktif"
    - "src/services/hardwareBridgeClient.ts menyediakan printAndOpenEntry, printTicketOnly, openEntryGate, openExitGate, dan testBridgePrint dengan AbortController timeout eksplisit serta event status live (arduinoConnected, printerMode, activePrinterName) dan ENTRY_PRESSED"
    - "src/lib/printer.ts menormalisasi mode legacy 'local_bridge' menjadi 'HARDWARE_BRIDGE' tanpa memutus konfigurasi lama, dan merutekan seluruh perintah cetak (termasuk Cetak Ulang Karcis) ke Bridge saat HARDWARE_BRIDGE aktif sambil mempertahankan webusb, bluetooth, browser_kiosk, dan RAWBT tanpa regresi"
    - "src/utils/escposBuilder.ts mendukung barcodeMode ('qr' | 'code128' | 'both') termasuk perintah ESC/POS Code 128 (GS k 73)"
    - "src/utils/dispenserConfig.ts mendukung DeviceOperationalMode 'AUTO_GATE_BRIDGE' beserta 5 pengaturan Mode 3, dan src/utils/devicePrefix.ts menyediakan peekNextDailyTicketNumber agar nomor urut tidak terbakar jika cetak fail-safe gagal"
    - "Unit test npm run test:printer dan tests/dispenserConfig.test.ts serta npm run typecheck lulus tanpa error"
  artifacts:
    - "src/services/hardwareBridgeClient.ts adalah sumber tunggal klien WebSocket & REST Local Hardware Bridge"
    - "src/lib/hardwareBridge.ts menjadi re-export tipis dari src/services/hardwareBridgeClient.ts"
    - "src/utils/escposBuilder.ts mengekspor buildEscPosCode128Bytes dan mendukung barcodeMode"
    - "src/utils/devicePrefix.ts mengekspor peekNextDailyTicketNumber"
  key_links:
    - "src/lib/printer.ts memanggil printTicketOnly dari src/services/hardwareBridgeClient.ts ketika mode aktif adalah HARDWARE_BRIDGE"
    - "src/services/hardwareBridgeClient.ts membaca konfigurasi printer & dispenser dari localStorage untuk menentukan shouldAutoConnectBridge()"
---

# Plan 17.3: Service `hardwareBridgeClient.ts`, Cetak ESC/POS Barcode 1D/QR & Utilitas Konfigurasi Mode 3

<objective>
Membangun lapisan layanan dan utilitas inti frontend untuk integrasi Local Hardware Bridge & Mode Bisnis 3: membuat modul global `src/services/hardwareBridgeClient.ts` (WebSocket auto-reconnect 3 detik + 5 fungsi async bertimeout), memperbarui ESC/POS builder & router printer (`HARDWARE_BRIDGE` + `barcodeMode` QR/Code 128/Both + kompatibilitas mundur `'local_bridge'`), memperluas utilitas konfigurasi Mode 3 di `dispenserConfig.ts`, serta menambahkan `peekNextDailyTicketNumber` di `devicePrefix.ts` untuk fail-safe cetak-baru-simpan.

Purpose: Menyediakan fondasi klien hardware dan utilitas cetak/konfigurasi yang 100% teruji unit sebelum dihubungkan ke komponen UI Pengaturan, Header, dan Workspace Pos Parkir.
Output: `src/services/hardwareBridgeClient.ts`, pembaruan `src/lib/hardwareBridge.ts`, `src/utils/escposBuilder.ts`, `src/lib/thermalEscPos.ts`, `src/lib/printer.ts`, `src/utils/dispenserConfig.ts`, `src/utils/devicePrefix.ts`, `tests/escposRawbt.test.ts`, dan `tests/dispenserConfig.test.ts`.
</objective>

<context>
Load for context:
- .gsd/ROADMAP.md
- src/types/domain.ts
- src/lib/hardwareBridge.ts
- src/utils/escposBuilder.ts
- src/lib/thermalEscPos.ts
- src/lib/printer.ts
- src/utils/dispenserConfig.ts
- src/utils/devicePrefix.ts
- tests/escposRawbt.test.ts
- tests/dispenserConfig.test.ts
</context>

<tasks>

<task type="auto">
  <name>Buat service global src/services/hardwareBridgeClient.ts & jadikan src/lib/hardwareBridge.ts re-export kompatibilitas</name>
  <files>src/services/hardwareBridgeClient.ts, src/lib/hardwareBridge.ts</files>
  <action>
    1. Buat `src/services/hardwareBridgeClient.ts` (TypeScript ketat, 0 `any`):
       - **Manajemen URL Bridge (`localStorage` key `nomor_parkir_bridge_url`):**
         * `DEFAULT_BRIDGE_URL = 'http://127.0.0.1:3001'`
         * `getHardwareBridgeBaseUrl()`: prioritaskan `window.nomorParkirDesktop?.bridgeUrl` bila di Desktop App, lalu `localStorage`, lalu `DEFAULT_BRIDGE_URL`.
         * `setHardwareBridgeBaseUrl(rawUrl: string): string`: validasi `http://` atau `https://`, buang trailing slash, simpan ke `localStorage`; bila WebSocket sedang aktif (`shouldStayConnected`), panggil `reconnectBridge()` agar langsung berpindah ke URL baru.
         * `getHardwareBridgeWsUrl()`: konversi `https://` -> `wss://` dan `http://` -> `ws://`.
       - **Auto-connect & WebSocket 3 detik:**
         * `shouldAutoConnectBridge()`: return `true` jika `isDesktopApp()` OR printer mode di `localStorage` adalah `'HARDWARE_BRIDGE'` atau `'local_bridge'` OR `deviceMode` di `nomor_parkir_dispenser_config` adalah `'AUTO_GATE_BRIDGE'`.
         * Auto-reconnect setiap **3000 ms** (`RECONNECT_INTERVAL_MS = 3000`) saat `shouldStayConnected` aktif; tangani recovery pada event `focus`, `online`, `visibilitychange`; deduplikasi `ENTRY_PRESSED` (`ENTRY_DEDUP_WINDOW_MS = 300`).
         * Sediakan tipe `BridgeLiveSummary`: `{ wsState: BridgeConnectionState; wsConnected: boolean; arduinoConnected: boolean; arduinoPort: string | null; printerMode: string | null; activePrinterName: string | null; status: HardwareBridgeStatus | null }` serta fungsi `getBridgeLiveSummary()` dan `subscribeBridgeStatus(listener)`.
       - **Helper HTTP dengan Timeout Eksplisit (`fetchWithTimeout` via `AbortController`):**
         * Timeout default: `PRINT_TIMEOUT_MS = 6000` untuk cetak/print-and-open/test print; `GATE_TIMEOUT_MS = 4000` untuk open gate & fetch status.
       - **5 Fungsi Async Utama:**
         1. `printAndOpenEntry(ticketPayload: HardwareBridgePrintPayload): Promise<BridgePrintResult>` -> `POST {bridgeUrl}/api/entry/print-and-open` (mengembalikan `{ ok, status, printed, gateOpened, message }`, menangani khusus HTTP `502` gagal cetak / gate tetap tertutup, HTTP `503` tercetak tapi Arduino gagal buka, serta `AbortError` timeout).
         2. `printTicketOnly(ticketPayload: HardwareBridgePrintPayload): Promise<BridgePrintResult>` -> `POST {bridgeUrl}/api/printer/print`.
         3. `openEntryGate(): Promise<{ ok: boolean; message: string }>` -> `POST {bridgeUrl}/api/gate/open-entry`.
         4. `openExitGate(): Promise<{ ok: boolean; message: string }>` -> `POST {bridgeUrl}/api/gate/open-exit`.
         5. `testBridgePrint(overrides?: Partial<HardwareBridgePrintPayload>): Promise<BridgePrintResult>` -> `POST {bridgeUrl}/api/printer/test`.
       - Pertahankan seluruh ekspor kompatibilitas yang dipakai kode lama (`printRawEscPosViaBridge`, `printAndOpenEntryViaBridge`, `openEntryGateViaBridge`, `openExitGateViaBridge`, `fetchBridgeStatus`, `ensureBridgeConnected`, `disconnectBridge`, `reconnectBridge`, `subscribeEntryPressed`, `getBridgeConnectionState`, `isDesktopApp`, `PARKED_LIST_CHANGED_EVENT`).
    2. Ubah `src/lib/hardwareBridge.ts` menjadi thin re-export (`export * from '../services/hardwareBridgeClient';`) sehingga seluruh import lama tetap bekerja tanpa duplikasi state singleton.
    AVOID: Membuat `setInterval` HTTP polling ke `/api/status` because pembaruan status hardware sudah diterima real-time via WebSocket `STATUS` (hanya lakukan 1x `fetchBridgeStatus()` saat `ws.onopen` atau permintaan manual).
  </action>
  <verify>npx tsc --noEmit --skipLibCheck src/services/hardwareBridgeClient.ts 2>$null; npm run typecheck</verify>
  <done>`src/services/hardwareBridgeClient.ts` mengimplementasikan singleton WebSocket 3 detik & 5 fungsi async bertimeout, dan `src/lib/hardwareBridge.ts` meneruskan ekspor tanpa duplikasi state.</done>
</task>

<task type="auto">
  <name>Perbarui ESC/POS Code 128 di escposBuilder.ts & routing printer HARDWARE_BRIDGE di printer.ts</name>
  <files>src/utils/escposBuilder.ts, src/lib/thermalEscPos.ts, src/lib/printer.ts</files>
  <action>
    1. Perbarui `src/utils/escposBuilder.ts`:
       - Tambahkan `buildEscPosCode128Bytes(data: string): Uint8Array` menggunakan `GS h 80` (`[0x1d, 0x68, 0x50]`), `GS w 2` (`[0x1d, 0x77, 0x02]`), `GS H 0` (`[0x1d, 0x48, 0x00]`), dan `GS k 73` (`[0x1d, 0x6b, 0x49, payloadBytes.length + 2, 0x7b, 0x42, ...payloadBytes]`).
       - Tambahkan `barcodeMode?: TicketBarcodeMode` pada `EscPosBuilderOptions` (default `'qr'`).
       - Di `buildEscPosTicket`: pada Hero Block setelah nomor karcis 6 digit, cetak QR Code saja (`'qr'`), Code 128 saja (`'code128'`), atau QR + newline + Code 128 (`'both'`).
    2. Perbarui `src/lib/thermalEscPos.ts`:
       - Teruskan `barcodeMode: config.barcodeMode ?? 'qr'` ke `buildEscPosTicket` dan ekspor `buildEscPosCode128Bytes`.
    3. Perbarui `src/lib/printer.ts`:
       - Ekspor konstanta event `PRINTER_CONFIG_CHANGED_EVENT = 'nomor-parkir:printer-config-changed'` dan kirim `CustomEvent` saat `savePrinterConfig()` dipanggil agar `App.tsx` & `AppShell.tsx` langsung bereaksi saat mode printer diubah.
       - Perbarui `DEFAULT_PRINTER_CONFIG` dengan `bridgeUrl: 'http://127.0.0.1:3001'` dan `barcodeMode: 'qr'`.
       - Di `loadPrinterConfig()`:
         * Terima `'HARDWARE_BRIDGE'` maupun legacy `'local_bridge'` dari `localStorage` dan normalkan keduanya menjadi `'HARDWARE_BRIDGE'`.
         * Pada Desktop App (`isDesktopApp()`), default mode tetap `'HARDWARE_BRIDGE'` dan `'webusb'` tetap dialihkan ke `'HARDWARE_BRIDGE'`.
         * Muat `bridgeUrl` (sinkron dengan `getHardwareBridgeBaseUrl()`) dan `barcodeMode` (`'qr' | 'code128' | 'both'`, default `'qr'`).
       - Di `savePrinterConfig(config)`: simpan `bridgeUrl` melalui `setHardwareBridgeBaseUrl(config.bridgeUrl)` (kecuali saat `isDesktopApp()`), simpan ke `localStorage`, dan dispatch `PRINTER_CONFIG_CHANGED_EVENT`.
       - Di `connectPrinterDevice(mode)` & `printParkingTicket(ticket, config)`:
         * Gunakan `'HARDWARE_BRIDGE'` (mengganti cek `'local_bridge'`).
         * Saat `effectiveMode === 'HARDWARE_BRIDGE'`: bangun byte ESC/POS menggunakan `buildEscPosTicketBytes(ticket, config)` (yang sudah membawa `barcodeMode` & label `[CETAK ULANG / DUPLIKAT]` jika `isReprint`) lalu kirim melalui `printTicketOnly(...)` di `src/services/hardwareBridgeClient.ts`.
         * Pastikan `webusb`, `bluetooth`, `browser_kiosk`, dan `RAWBT` tetap berjalan 100% tanpa perubahan perilaku.
    AVOID: Menghapus dukungan baca `'local_bridge'` di `loadPrinterConfig()` because instalasi lama/Desktop App yang sudah menyimpan `'local_bridge'` di `localStorage` harus otomatis bermigrasi mulus ke `'HARDWARE_BRIDGE'`.
  </action>
  <verify>npm run test:printer</verify>
  <done>Seluruh mode cetak lama utuh, `HARDWARE_BRIDGE` merutekan cetak & cetak ulang via `printTicketOnly`, dan `buildEscPosCode128Bytes` terintegrasi di `escposBuilder.ts`.</done>
</task>

<task type="auto">
  <name>Perluas dispenserConfig.ts (Mode 3), tambah peekNextDailyTicketNumber di devicePrefix.ts, & perbarui unit tests</name>
  <files>src/utils/dispenserConfig.ts, src/utils/devicePrefix.ts, tests/escposRawbt.test.ts, tests/dispenserConfig.test.ts</files>
  <action>
    1. Perbarui `src/utils/dispenserConfig.ts`:
       - Tambahkan `MIN_AUTO_GATE_COOLDOWN_SECONDS = 1`, `MAX_AUTO_GATE_COOLDOWN_SECONDS = 15`, `DEFAULT_AUTO_GATE_COOLDOWN_SECONDS = 3`, dan `clampAutoGateCooldownSeconds(value: number): number`.
       - Perbarui `normalizeDeviceMode(value: unknown): DeviceOperationalMode` menerima `'STAFF'`, `'DISPENSER'`, dan `'AUTO_GATE_BRIDGE'` (default `'STAFF'`).
       - Perbarui `DEFAULT_DISPENSER_CONFIG` dan `normalizeDispenserConfig` menyertakan 5 field Mode 3 dengan default aman:
         * `autoUseBridgePrinter: true`
         * `autoPrintAndOpenEntry: true`
         * `autoOpenExitGate: true`
         * `backgroundEntryNotify: true`
         * `autoGateCooldownSeconds: DEFAULT_AUTO_GATE_COOLDOWN_SECONDS` (3 detik)
    2. Perbarui `src/utils/devicePrefix.ts`:
       - Tambahkan `peekNextDailyTicketNumber(now: Date = new Date()): string` yang menghitung `${prefix}${String(nextSeq).padStart(4, '0')}` persis seperti `getNextDailyTicketNumber(now)` TANPA menulis ke `DAILY_SEQ_STORAGE_KEY`, sehingga bila `printAndOpenEntry` fail-safe gagal, nomor urut tidak terbuang percuma.
    3. Perbarui unit tests:
       - `tests/escposRawbt.test.ts`: tambahkan assertion untuk `barcodeMode: 'code128'` (memuat `[0x1d, 0x6b, 0x49]` + `{B` dan tidak memuat QR `0x1d, 0x28, 0x6b`) serta `barcodeMode: 'both'` (memuat keduanya).
       - `tests/dispenserConfig.test.ts`: tambahkan assertion normalisasi `deviceMode: 'AUTO_GATE_BRIDGE'`, default 5 field Mode 3, dan clamping `autoGateCooldownSeconds` (1–15, default 3) tanpa mengubah test lama.
    AVOID: Mengubah `DEFAULT_COOLDOWN_SECONDS = 4` milik Mode 2 (`DISPENSER`) because unit test Phase 14 menguji nilai tersebut.
  </action>
  <verify>npm run test:printer; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck</verify>
  <done>`npm run test:printer` dan `npm run typecheck` lulus 100%; `AUTO_GATE_BRIDGE` & `peekNextDailyTicketNumber` teruji.</done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] `src/services/hardwareBridgeClient.ts` mengekspor WebSocket client 3s auto-reconnect & 5 fungsi async bertimeout
- [ ] `src/lib/printer.ts` menormalisasi `'local_bridge'` -> `'HARDWARE_BRIDGE'` dan merutekan cetak + cetak ulang ke Bridge
- [ ] `src/utils/escposBuilder.ts` mendukung `'qr'`, `'code128'`, dan `'both'`
- [ ] `src/utils/dispenserConfig.ts` mendukung `AUTO_GATE_BRIDGE` + 5 field Mode 3 dan `src/utils/devicePrefix.ts` menyediakan `peekNextDailyTicketNumber`
- [ ] `npm run test:printer` dan `npm run typecheck` lulus tanpa error
</verification>

<success_criteria>
- [ ] All tasks verified
- [ ] Must-haves confirmed
</success_criteria>
