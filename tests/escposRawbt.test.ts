import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEscPosTicket,
  ESC_POS_ALIGN_CENTER,
  ESC_POS_ALIGN_LEFT,
  ESC_POS_BOLD_ON,
  ESC_POS_DOUBLE_HEIGHT_ON,
  ESC_POS_FEED_LINES,
  ESC_POS_INIT,
  ESC_POS_PARTIAL_CUT,
  type EscPosTicketPayload,
} from '../src/utils/escposBuilder';
import {
  buildRawBtUri,
  isAndroidDevice,
  printViaRawBT,
  uint8ArrayToBase64,
} from '../src/utils/rawbtPrinter';
import type { ThermalPrinterConfig } from '../src/types/domain';

function containsSubsequence(haystack: Uint8Array, needle: readonly number[]): boolean {
  if (needle.length === 0 || haystack.length < needle.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let matched = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

const SAMPLE_ENTRY_TICKET: EscPosTicketPayload = {
  ticketNumber: 'PK-0842',
  plateNumber: 'B 1234 XYZ',
  vehicleName: 'Mobil Pribadi',
  entryTimeFormatted: '09:15 WIB',
  amount: 5000,
  receiptType: 'ENTRY',
};

test('escposBuilder generates valid 58mm ESC/POS payload (32 chars/line)', () => {
  const bytes = buildEscPosTicket(SAMPLE_ENTRY_TICKET, {
    paperWidth: '58mm',
    venueName: 'Wisata Alam Telaga Biru',
    footerMessage: 'Terima kasih atas kunjungan Anda.',
  });

  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(Array.from(bytes.slice(0, 2)), Array.from(ESC_POS_INIT));
  assert.ok(containsSubsequence(bytes, ESC_POS_ALIGN_CENTER));
  assert.ok(containsSubsequence(bytes, ESC_POS_ALIGN_LEFT));
  assert.ok(containsSubsequence(bytes, ESC_POS_BOLD_ON));
  assert.ok(containsSubsequence(bytes, ESC_POS_DOUBLE_HEIGHT_ON));
  assert.ok(containsSubsequence(bytes, ESC_POS_FEED_LINES));
  assert.deepEqual(Array.from(bytes.slice(-4)), Array.from(ESC_POS_PARTIAL_CUT));

  const decoded = new TextDecoder().decode(bytes);
  assert.ok(decoded.includes('WISATA ALAM TELAGA BIRU'));
  assert.ok(decoded.includes('KARCIS PARKIR RESMI'));
  assert.ok(decoded.includes('PK-0842'));
  assert.ok(decoded.includes('B 1234 XYZ'));
  assert.ok(decoded.includes('-'.repeat(32)));
  assert.ok(!decoded.includes('-'.repeat(48)));
  assert.ok(decoded.includes('TARIF FLAT'));
  assert.ok(decoded.includes('Rp 5.000'));
});

test('escposBuilder generates valid 80mm ESC/POS payload (48 chars/line)', () => {
  const bytes = buildEscPosTicket(SAMPLE_ENTRY_TICKET, {
    paperWidth: '80mm',
    venueName: 'Wisata Alam Telaga Biru',
    footerMessage: 'Simpan karcis ini.',
  });

  assert.deepEqual(Array.from(bytes.slice(0, 2)), Array.from(ESC_POS_INIT));
  assert.deepEqual(Array.from(bytes.slice(-4)), Array.from(ESC_POS_PARTIAL_CUT));

  const decoded = new TextDecoder().decode(bytes);
  assert.ok(decoded.includes('-'.repeat(48)));
  const vehicleLine = decoded
    .split('\n')
    .find((line) => line.includes('Kendaraan') && line.includes('Mobil Pribadi'));
  assert.ok(vehicleLine !== undefined);
  const printedPortion = vehicleLine.slice(vehicleLine.indexOf('Kendaraan'));
  assert.equal(printedPortion.length, 48);
});

test('escposBuilder formats exit receipt and VIP status properly', () => {
  const bytes = buildEscPosTicket(
    {
      ticketNumber: 'PK-0901',
      plateNumber: 'D 7777 VIP',
      vehicleName: 'Bus Pariwisata',
      entryTimeFormatted: '08:00 WIB',
      exitTimeFormatted: '12:30 WIB',
      amount: 0,
      paymentMethod: 'VIP',
      isVip: true,
      vipReason: 'Tamu Undangan',
      receiptType: 'EXIT',
    },
    {
      paperWidth: '58mm',
      venueName: 'Telaga Biru',
      footerMessage: 'Hati-hati di jalan.',
    }
  );

  const decoded = new TextDecoder().decode(bytes);
  assert.ok(decoded.includes('STRUK KELUAR PARKIR'));
  assert.ok(decoded.includes('Jam Keluar'));
  assert.ok(decoded.includes('12:30 WIB'));
  assert.ok(decoded.includes('Metode'));
  assert.ok(decoded.includes('Gratis / VIP'));
  assert.ok(decoded.includes('STATUS'));
  assert.ok(decoded.includes('VIP (GRATIS)'));
  assert.ok(decoded.includes('Alasan VIP'));
  assert.ok(decoded.includes('Tamu Undangan'));
});

test('uint8ArrayToBase64 converts small and 100KB Uint8Array without RangeError', () => {
  const ticketBytes = buildEscPosTicket(SAMPLE_ENTRY_TICKET, {
    paperWidth: '58mm',
    venueName: 'Wisata Alam Telaga Biru',
    footerMessage: 'Terima kasih.',
  });

  const ticketBase64 = uint8ArrayToBase64(ticketBytes);
  assert.deepEqual(Uint8Array.from(Buffer.from(ticketBase64, 'base64')), ticketBytes);

  const uri = buildRawBtUri(ticketBytes);
  assert.ok(uri.startsWith('rawbt:base64,'));
  const uriPayload = uri.slice('rawbt:base64,'.length);
  assert.deepEqual(Uint8Array.from(Buffer.from(uriPayload, 'base64')), ticketBytes);

  const largePayload = new Uint8Array(100_000);
  for (let i = 0; i < largePayload.length; i += 1) {
    largePayload[i] = i % 256;
  }
  const largeBase64 = uint8ArrayToBase64(largePayload);
  assert.deepEqual(Uint8Array.from(Buffer.from(largeBase64, 'base64')), largePayload);
});

test('isAndroidDevice and non-Android printViaRawBT warning behavior', () => {
  assert.equal(
    isAndroidDevice(
      'Mozilla/5.0 (Linux; Android 13; SM-A536E) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'
    ),
    true
  );
  assert.equal(
    isAndroidDevice(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'
    ),
    false
  );
  assert.equal(
    isAndroidDevice(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
    ),
    false
  );

  const rawBtConfig: ThermalPrinterConfig = {
    mode: 'RAWBT',
    paperWidth: '58mm',
    venueName: 'Wisata Alam Telaga Biru',
    footerMessage: 'Terima kasih.',
  };

  const result = printViaRawBT(SAMPLE_ENTRY_TICKET, rawBtConfig);
  assert.equal(result.isAndroid, false);
  assert.equal(result.ok, false);
  assert.ok(result.message.includes('Android'));
  assert.ok((result.byteLength ?? 0) > 0);
});
