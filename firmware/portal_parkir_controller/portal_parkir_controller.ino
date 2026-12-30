/*
 * ============================================================================
 *  KOTAK KONTROL PORTAL PARKIR 24/7 — ARDUINO NANO V3 (ATmega328P USB-C)
 * ============================================================================
 *  Spesifikasi Hardware:
 *    - Pin D2 : Input tombol masuk via PC817 (INPUT_PULLUP, tekan = LOW)
 *    - Pin D4 : Output trigger Relay 1 (Portal Masuk, Active HIGH)
 *    - Pin D5 : Output trigger Relay 2 (Portal Keluar, Active HIGH)
 *    - Serial : 115200 baud (COM3)
 *
 *  Fitur Keamanan 24/7 (Hasil Audit):
 *    1. Anti-kedip saat boot/reset (digitalWrite LOW sebelum pinMode OUTPUT)
 *    2. Hardware Watchdog Timer 2 detik (<avr/wdt.h>) — anti-hang saat pulsa 800ms
 *    3. Mendukung New Bootloader (Optiboot) MAUPUN Old Bootloader (anti-bootloop)
 *    4. Bebas Arduino `String` (tanpa fragmentasi heap SRAM untuk operasi berbulan-bulan)
 *    5. Aman terhadap rollover millis() (49,7 hari non-stop)
 *    6. Anti ghost-press saat boot jika tombol sedang tertekan
 *
 *  Protokol Serial (115200 baud, akhiran \n atau \r\n):
 *    - Nano -> PC : ENTRY_PRESSED
 *    - PC -> Nano : OPEN_ENTRY   (pulsa non-blocking 800 ms pada D4)
 *                   OPEN_EXIT    (pulsa non-blocking 800 ms pada D5)
 *                   PING         (balas: PONG — opsional cek koneksi)
 * ============================================================================
 */

#include <avr/wdt.h>
#include <avr/interrupt.h>
#include <string.h>

// ============================================================================
//  PILIHAN BOOTLOADER ARDUINO NANO (WAJIB SESUAIKAN DENGAN ARDUINO IDE!)
// ============================================================================
//  Set 1 : Jika upload berhasil pakai Tools -> Processor -> "ATmega328P" (Optiboot / New)
//  Set 0 : Jika upload HARUS pakai   Tools -> Processor -> "ATmega328P (Old Bootloader)"
//          (Mencegah bug bootloop 15ms pada Old Bootloader!)
#define USE_OPTIBOOT_HW_WDT 1

// ============================================================================
//  KONFIGURASI PIN & LOGIKA
// ============================================================================
const uint8_t PIN_BTN_ENTRY   = 2;    // PC817 V1 -> D2 (INPUT_PULLUP)
const uint8_t PIN_RELAY_ENTRY = 4;    // D4 -> Relay IN1 (Portal Masuk)
const uint8_t PIN_RELAY_EXIT  = 5;    // D5 -> Relay IN2 (Portal Keluar)

const uint8_t RELAY_ON        = HIGH; // Jumper S1 & S2 wajib posisi HIGH-COM!
const uint8_t RELAY_OFF       = LOW;
const uint8_t BTN_ACTIVE      = LOW;  // PC817 menarik D2 ke GND saat ditekan

// ============================================================================
//  KONFIGURASI TIMING (milidetik)
// ============================================================================
const uint32_t DEBOUNCE_PRESS_MS = 80UL;    // Wajib tertekan stabil 80 ms
const uint32_t RELEASE_HOLD_MS   = 200UL;   // Wajib lepas stabil 200 ms
const uint32_t COOLDOWN_MS       = 3000UL;  // Jeda minimum antar pemicuan 3000 ms
const uint32_t RELAY_PULSE_MS    = 800UL;   // Durasi pulsa buka palang 800 ms

// ============================================================================
//  STRUKTUR DATA NON-BLOCKING
// ============================================================================
struct RelayChannel {
  uint8_t  pin;
  bool     active;
  uint32_t startMs;
};

RelayChannel relayEntry = { PIN_RELAY_ENTRY, false, 0 };
RelayChannel relayExit  = { PIN_RELAY_EXIT,  false, 0 };

enum ButtonState : uint8_t {
  BTN_IDLE = 0,
  BTN_WAIT_RELEASE
};

ButtonState btnState          = BTN_IDLE;
bool        pressTimingActive = false;
uint32_t    pressStartMs      = 0;
bool        releaseTimingAct  = false;
uint32_t    releaseStartMs    = 0;
bool        cooldownActive    = false;
uint32_t    cooldownStartMs   = 0;

// Buffer serial statis (bebas heap fragmentation)
char    rxBuf[32];
uint8_t rxIdx      = 0;
bool    rxOverflow = false;

// ============================================================================
//  WATCHDOG TIMER (2 DETIK)
// ============================================================================
#if !USE_OPTIBOOT_HW_WDT
// Mode aman untuk Arduino Nano "Old Bootloader" (Interrupt-Only, WDE = 0)
ISR(WDT_vect) {
  // Paksa D4 (PD4) & D5 (PD5) ke LOW langsung via register hardware (1 siklus CPU)
  PORTD &= ~((1 << PD4) | (1 << PD5));
  // Lompat kembali ke awal program tanpa masuk loop Old Bootloader
  asm volatile ("jmp 0");
}

static void enableWatchdog2s() {
  cli();
  wdt_reset();
  MCUSR &= ~(1 << WDRF);
  WDTCSR |= (1 << WDCE) | (1 << WDE);
  // WDIE = 1 (Interrupt), WDE = 0 (No HW Reset), WDP2|WDP1|WDP0 = 2.0 detik
  WDTCSR = (1 << WDIE) | (1 << WDP2) | (1 << WDP1) | (1 << WDP0);
  sei();
}
#else
// Mode Hardware Watchdog penuh untuk New Bootloader (Optiboot)
static void enableWatchdog2s() {
  wdt_enable(WDTO_2S);
}
#endif

// ============================================================================
//  FUNGSI RELAY NON-BLOCKING
// ============================================================================
static void triggerRelay(RelayChannel &ch, uint32_t now) {
  // Abaikan jika pulsa masih berjalan (mencegah double-hold)
  if (ch.active) {
    return;
  }
  digitalWrite(ch.pin, RELAY_ON);
  ch.active  = true;
  ch.startMs = now;
}

static void updateRelay(RelayChannel &ch, uint32_t now) {
  if (ch.active && (uint32_t)(now - ch.startMs) >= RELAY_PULSE_MS) {
    digitalWrite(ch.pin, RELAY_OFF);
    ch.active = false;
  }
}

// ============================================================================
//  PEMROSESAN PERINTAH SERIAL (BEBAS `String`)
// ============================================================================
static void processSerialCommand(char *cmd, uint32_t now) {
  // Buang spasi/tab di awal
  while (*cmd == ' ' || *cmd == '\t') {
    cmd++;
  }

  // Buang spasi/tab/\r di akhir
  size_t len = strlen(cmd);
  while (len > 0 && (cmd[len - 1] == ' ' || cmd[len - 1] == '\t' || cmd[len - 1] == '\r')) {
    cmd[--len] = '\0';
  }

  if (len == 0) {
    return;
  }

  if (strcmp(cmd, "OPEN_ENTRY") == 0) {
    triggerRelay(relayEntry, now);
  } else if (strcmp(cmd, "OPEN_EXIT") == 0) {
    triggerRelay(relayExit, now);
  } else if (strcmp(cmd, "PING") == 0) {
    Serial.println(F("PONG"));
  }
}

static void pollSerial(uint32_t now) {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();

    if (c == '\n') {
      if (!rxOverflow) {
        rxBuf[rxIdx] = '\0';
        processSerialCommand(rxBuf, now);
      }
      rxIdx      = 0;
      rxOverflow = false;
    } else if (c != '\r') {
      if (rxIdx < sizeof(rxBuf) - 1) {
        rxBuf[rxIdx++] = c;
      } else {
        // Baris terlalu panjang (noise) -> buang hingga '\n' berikutnya
        rxOverflow = true;
      }
    }
  }
}

// ============================================================================
//  PEMBACAAN TOMBOL MASUK D2 (DEBOUNCE 80ms + WAJIB LEPAS 200ms + COOLDOWN 3s)
// ============================================================================
static void updateEntryButton(uint32_t now) {
  // Bersihkan status cooldown secara aman terhadap rollover 49,7 hari
  if (cooldownActive && (uint32_t)(now - cooldownStartMs) >= COOLDOWN_MS) {
    cooldownActive = false;
  }

  bool isPressed = (digitalRead(PIN_BTN_ENTRY) == BTN_ACTIVE);

  if (btnState == BTN_IDLE) {
    if (isPressed && !cooldownActive) {
      if (!pressTimingActive) {
        pressTimingActive = true;
        pressStartMs      = now;
      } else if ((uint32_t)(now - pressStartMs) >= DEBOUNCE_PRESS_MS) {
        // Tombol valid ditekan stabil >= 80 ms
        Serial.println(F("ENTRY_PRESSED"));

        // Aktifkan cooldown 3000 ms & wajib lepas 200 ms sebelum bisa ditekan lagi
        cooldownActive    = true;
        cooldownStartMs   = now;
        pressTimingActive = false;
        releaseTimingAct  = false;
        btnState          = BTN_WAIT_RELEASE;
      }
    } else {
      // Tombol dilepas sebelum 80 ms atau masih dalam masa cooldown -> reset debounce
      pressTimingActive = false;
    }
  } else {
    // BTN_WAIT_RELEASE: wajib lepas stabil >= 200 ms sebelum kembali ke BTN_IDLE
    if (!isPressed) {
      if (!releaseTimingAct) {
        releaseTimingAct = true;
        releaseStartMs   = now;
      } else if ((uint32_t)(now - releaseStartMs) >= RELEASE_HOLD_MS) {
        releaseTimingAct = false;
        btnState         = BTN_IDLE;
      }
    } else {
      // Masih ditekan / memantul -> ulangi hitungan lepas 200 ms
      releaseTimingAct = false;
    }
  }
}

// ============================================================================
//  SETUP & MAIN LOOP
// ============================================================================
void setup() {
  // 1. Matikan WDT secepat mungkin saat boot
  MCUSR = 0;
  wdt_disable();

  // 2. Kunci pin relay ke LOW SEBELUM diubah menjadi OUTPUT (mencegah klik saat boot)
  digitalWrite(PIN_RELAY_ENTRY, RELAY_OFF);
  digitalWrite(PIN_RELAY_EXIT,  RELAY_OFF);
  pinMode(PIN_RELAY_ENTRY, OUTPUT);
  pinMode(PIN_RELAY_EXIT,  OUTPUT);

  // 3. Konfigurasi input tombol masuk via PC817
  pinMode(PIN_BTN_ENTRY, INPUT_PULLUP);

  // 4. Anti ghost-press: jika tombol sudah tertekan saat baru nyala, tunggu dilepas dulu
  if (digitalRead(PIN_BTN_ENTRY) == BTN_ACTIVE) {
    btnState = BTN_WAIT_RELEASE;
  }

  // 5. Mulai komunikasi serial 115200 baud ke PC loket
  Serial.begin(115200);

  // 6. Aktifkan Watchdog Timer 2 detik di baris paling akhir setup()
  enableWatchdog2s();
}

void loop() {
  // Reset Watchdog di setiap putaran loop (jika MCU hang > 2 detik, otomatis pulih & relay OFF)
  wdt_reset();

  uint32_t now = millis();

  // Proses perintah masuk dari PC (OPEN_ENTRY / OPEN_EXIT / PING)
  pollSerial(now);

  // Update timer non-blocking 800 ms untuk kedua relay
  updateRelay(relayEntry, now);
  updateRelay(relayExit,  now);

  // Update state machine tombol masuk (D2)
  updateEntryButton(now);
}
