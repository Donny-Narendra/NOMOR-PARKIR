import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEscPosTicket,
  ESC_POS_ALIGN_CENTER,
  ESC_POS_ALIGN_LEFT,
  ESC_POS_BOLD_OFF,
  ESC_POS_BOLD_ON,
  ESC_POS_FEED_LINES,
  ESC_POS_INIT,
  ESC_POS_NORMAL_SIZE,
  ESC_POS_PARTIAL_CUT,
  ESC_POS_TRIPLE_SIZE_ON,
  type EscPosTicketPayload,
} from '../src/utils/escposBuilder';
import { buildBrowserPrintReceiptHtml } from '../src/lib/printer';
import {
  buildRawBtUri,
  isAndroidDevice,
  printViaRawBT,
  uint8ArrayToBase64,
} from '../src/utils/rawbtPrinter';
import type { ThermalPrinterConfig } from '../src/types/domain';

function findSubsequenceIndex(haystack: Uint8Array, needle: readonly number[]): number {
  if (needle.length === 0 || haystack.length < needle.length) return -1;
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let matched = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

function containsSubsequence(haystack: Uint8Array, needle: readonly number[]): boolean {
  return findSubsequenceIndex(haystack, needle) !== -1;
}

const SAMPLE_ENTRY_TICKET: EscPosTicketPayload = {
  ticketNumber: '110004',
  plateNumber: 'B 1234 XYZ',
  vehicleName: 'Mobil Pribadi',
  entryTimeFormatted: '05/12 08.48 WIB',
  amount: 5000,
  receiptType: 'ENTRY',
};

test('escposBuilder generates valid 58mm ESC/POS payload (32 chars/line) with 3x ticket number & reset', () => {
  const bytes = buildEscPosTicket(SAMPLE_ENTRY_TICKET, {
    paperWidth: '58mm',
    venueName: 'Wisata Alam Telaga Biru',
    footerMessage: 'Terima kasih atas kunjungan Anda. Simpan karcis ini.',
  });

  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(Array.from(bytes.slice(0, 2)), Array.from(ESC_POS_INIT));
  assert.ok(containsSubsequence(bytes, ESC_POS_ALIGN_CENTER));
  assert.ok(containsSubsequence(bytes, ESC_POS_ALIGN_LEFT));
  assert.ok(containsSubsequence(bytes, ESC_POS_BOLD_ON));
  assert.ok(containsSubsequence(bytes, ESC_POS_TRIPLE_SIZE_ON));
  assert.ok(containsSubsequence(bytes, ESC_POS_FEED_LINES));
  assert.deepEqual(Array.from(bytes.slice(-4)), Array.from(ESC_POS_PARTIAL_CUT));

  // Verify exact sequence: Center + Bold ON + Triple Size (0x1D 0x21 0x22) -> "110004\n" -> Normal (0x1D 0x21 0x00) + Bold OFF
  const ticketBytes = Array.from(new TextEncoder().encode('110004\n'));
  const expectedHeroSequence = [
    ...ESC_POS_ALIGN_CENTER,
    ...ESC_POS_BOLD_ON,
    ...ESC_POS_TRIPLE_SIZE_ON,
    ...ticketBytes,
    ...ESC_POS_NORMAL_SIZE,
    ...ESC_POS_BOLD_OFF,
  ];
  const heroSeqIndex = findSubsequenceIndex(bytes, expectedHeroSequence);
  assert.ok(heroSeqIndex !== -1, 'Expected 0x1B 0x61 0x01 + 0x1B 0x45 0x01 + 0x1D 0x21 0x22 -> 110004 -> 0x1D 0x21 0x00 + 0x1B 0x45 0x00');

  const plateIndex = findSubsequenceIndex(bytes, Array.from(new TextEncoder().encode('Plat Nomor')));
  assert.ok(plateIndex > heroSeqIndex + expectedHeroSequence.length - 1, 'Reset must occur before Plat Nomor');

  const decoded = new TextDecoder().decode(bytes);
  assert.ok(decoded.includes('WISATA ALAM TELAGA BIRU'));
  assert.ok(decoded.includes('KARCIS PARKIR RESMI'));
  assert.ok(decoded.includes('NO. KARCIS'));
  assert.ok(decoded.includes('110004'));
  assert.ok(decoded.includes('Plat Nomor'));
  assert.ok(decoded.includes('B 1234 XYZ'));
  assert.ok(decoded.includes('05/12 08.48 WIB'));
  assert.ok(decoded.includes('='.repeat(32)));
  assert.ok(decoded.includes('-'.repeat(32)));
  assert.ok(!decoded.includes('-'.repeat(48)));
  assert.ok(decoded.includes('TARIF'));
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
  assert.ok(decoded.includes('='.repeat(48)));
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
      ticketNumber: '110901',
      plateNumber: 'D 7777 VIP',
      vehicleName: 'Bus Pariwisata',
      entryTimeFormatted: '05/12 08.00 WIB',
      exitTimeFormatted: '05/12 12.30 WIB',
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
  assert.ok(decoded.includes('NO. KARCIS'));
  assert.ok(decoded.includes('110901'));
  assert.ok(decoded.includes('Jam Keluar'));
  assert.ok(decoded.includes('05/12 12.30 WIB'));
  assert.ok(decoded.includes('Metode'));
  assert.ok(decoded.includes('Gratis / VIP'));
  assert.ok(decoded.includes('TARIF'));
  assert.ok(decoded.includes('GRATIS / VIP'));
  assert.ok(decoded.includes('Alasan VIP'));
  assert.ok(decoded.includes('Tamu Undangan'));
});

test('buildBrowserPrintReceiptHtml renders 58mm and 80mm print HTML with prominent 6-digit ticket number', () => {
  const html58 = buildBrowserPrintReceiptHtml(SAMPLE_ENTRY_TICKET, {
    mode: 'browser_kiosk',
    paperWidth: '58mm',
    venueName: 'Wisata Alam Telaga Biru',
    footerMessage: 'Terima kasih atas kunjungan Anda. Simpan karcis ini.',
  });

  assert.ok(html58.includes('size: 58mm auto;'));
  assert.ok(html58.includes('font-size: 30px;'));
  assert.ok(html58.includes('letter-spacing: 0.12em;'));
  assert.ok(html58.includes('white-space: nowrap;'));
  assert.ok(html58.includes('NO. KARCIS'));
  assert.ok(html58.includes('>110004<'));
  assert.ok(html58.includes('Plat Nomor'));
  assert.ok(html58.includes('TARIF'));
  assert.ok(html58.includes('Rp 5.000'));

  const html80 = buildBrowserPrintReceiptHtml(
    {
      ...SAMPLE_ENTRY_TICKET,
      isVip: true,
      paymentMethod: 'VIP',
      amount: 0,
    },
    {
      mode: 'browser_kiosk',
      paperWidth: '80mm',
      venueName: 'Wisata Alam Telaga Biru',
      footerMessage: 'Simpan karcis ini.',
    }
  );

  assert.ok(html80.includes('size: 80mm auto;'));
  assert.ok(html80.includes('font-size: 36px;'));
  assert.ok(html80.includes('letter-spacing: 0.18em;'));
  assert.ok(html80.includes('GRATIS / VIP'));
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

test('escposBuilder emits DUPLIKAT banner and reprintTime only when isReprint is true (58mm & 80mm)', () => {
  for (const paperWidth of ['58mm', '80mm'] as const) {
    const normalBytes = buildEscPosTicket(
      { ...SAMPLE_ENTRY_TICKET, isReprint: false, reprintTime: '05/12 10:15' },
      {
        paperWidth,
        venueName: 'Wisata Alam Telaga Biru',
        footerMessage: 'Simpan karcis ini.',
      }
    );
    const normalDecoded = new TextDecoder().decode(normalBytes);
    assert.ok(!normalDecoded.includes('CETAK ULANG'));
    assert.ok(!normalDecoded.includes('DUPLIKAT'));
    assert.ok(!normalDecoded.includes('Dicetak ulang:'));

    const reprintBytes = buildEscPosTicket(
      { ...SAMPLE_ENTRY_TICKET, isReprint: true, reprintTime: '05/12 10:15' },
      {
        paperWidth,
        venueName: 'Wisata Alam Telaga Biru',
        footerMessage: 'Simpan karcis ini.',
      }
    );
    const reprintDecoded = new TextDecoder().decode(reprintBytes);
    assert.ok(reprintDecoded.includes('*** [CETAK ULANG / DUPLIKAT] ***'));
    assert.ok(reprintDecoded.includes('Dicetak ulang: 05/12 10:15'));

    const subtitleIdx = reprintDecoded.indexOf('KARCIS PARKIR RESMI');
    const badgeIdx = reprintDecoded.indexOf('*** [CETAK ULANG / DUPLIKAT] ***');
    const heroLabelIdx = reprintDecoded.indexOf('NO. KARCIS');
    const reprintTimeIdx = reprintDecoded.indexOf('Dicetak ulang: 05/12 10:15');
    const footerIdx = reprintDecoded.indexOf('Simpan karcis ini.');
    assert.ok(subtitleIdx !== -1 && badgeIdx > subtitleIdx && heroLabelIdx > badgeIdx);
    assert.ok(reprintTimeIdx > heroLabelIdx && footerIdx > reprintTimeIdx);

    const expectedBadgeBytes = [
      ...ESC_POS_ALIGN_CENTER,
      ...ESC_POS_BOLD_ON,
      ...Array.from(new TextEncoder().encode('*** [CETAK ULANG / DUPLIKAT] ***\n')),
      ...ESC_POS_BOLD_OFF,
    ];
    assert.ok(containsSubsequence(reprintBytes, expectedBadgeBytes));

    const expectedHeroSequence = [
      ...ESC_POS_ALIGN_CENTER,
      ...ESC_POS_BOLD_ON,
      ...ESC_POS_TRIPLE_SIZE_ON,
      ...Array.from(new TextEncoder().encode('110004\n')),
      ...ESC_POS_NORMAL_SIZE,
      ...ESC_POS_BOLD_OFF,
    ];
    assert.ok(containsSubsequence(reprintBytes, expectedHeroSequence));
  }
});

test('buildBrowserPrintReceiptHtml renders DUPLIKAT badge and reprintTime only when isReprint is true', () => {
  for (const paperWidth of ['58mm', '80mm'] as const) {
    const normalHtml = buildBrowserPrintReceiptHtml(
      { ...SAMPLE_ENTRY_TICKET, isReprint: false, reprintTime: '05/12 10:15' },
      {
        mode: 'browser_kiosk',
        paperWidth,
        venueName: 'Wisata Alam Telaga Biru',
        footerMessage: 'Simpan karcis ini.',
      }
    );
    assert.ok(!normalHtml.includes('[CETAK ULANG / DUPLIKAT]'));
    assert.ok(!normalHtml.includes('Dicetak ulang:'));

    const reprintHtml = buildBrowserPrintReceiptHtml(
      { ...SAMPLE_ENTRY_TICKET, isReprint: true, reprintTime: '05/12 10:15' },
      {
        mode: 'browser_kiosk',
        paperWidth,
        venueName: 'Wisata Alam Telaga Biru',
        footerMessage: 'Simpan karcis ini.',
      }
    );
    assert.ok(reprintHtml.includes('[CETAK ULANG / DUPLIKAT]'));
    assert.ok(reprintHtml.includes('Dicetak ulang: 05/12 10:15'));
    assert.ok(reprintHtml.includes('>110004<'));

    const subtitlePos = reprintHtml.indexOf('KARCIS PARKIR RESMI');
    const badgePos = reprintHtml.indexOf('[CETAK ULANG / DUPLIKAT]');
    const heroPos = reprintHtml.indexOf('>110004<');
    const reprintTimePos = reprintHtml.indexOf('Dicetak ulang: 05/12 10:15');
    const footerPos = reprintHtml.indexOf('Simpan karcis ini.');
    assert.ok(subtitlePos !== -1 && badgePos > subtitlePos && heroPos > badgePos);
    assert.ok(reprintTimePos > heroPos && footerPos > reprintTimePos);
  }
});
