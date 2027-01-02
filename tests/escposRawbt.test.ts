import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEscPosCode128Bytes,
  buildEscPosQrCodeBytes,
  buildEscPosTicket,
  ESC_POS_ALIGN_CENTER,
  ESC_POS_ALIGN_LEFT,
  ESC_POS_BOLD_OFF,
  ESC_POS_BOLD_ON,
  ESC_POS_CODE128_HEIGHT,
  ESC_POS_CODE128_HRI_NONE,
  ESC_POS_CODE128_WIDTH,
  ESC_POS_FEED_LINES,
  ESC_POS_INIT,
  ESC_POS_NORMAL_SIZE,
  ESC_POS_PARTIAL_CUT,
  ESC_POS_TRIPLE_SIZE_ON,
  type EscPosTicketPayload,
} from '../src/utils/escposBuilder';
import { shouldAutoConnectBridge } from '../src/services/hardwareBridgeClient';
import {
  buildBrowserPrintReceiptHtml,
  connectPrinterDevice,
  connectWebUsbPrinter,
  hasSavedWebUsbModeOnDesktop,
  loadPrinterConfig,
  printParkingTicket,
  savePrinterConfig,
} from '../src/lib/printer';
import {
  buildQrCodeSvgString,
  formatEntryDateTimeWib2DigitYear,
} from '../src/utils/qrCodeSvg';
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

function buildExpectedEscPosQrSequence(ticketNumber: string, moduleSize: 5 | 6): number[] {
  const payload = Array.from(new TextEncoder().encode(ticketNumber));
  const storeLen = payload.length + 3;
  return [
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00,
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize,
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31,
    0x1d, 0x28, 0x6b, storeLen & 0xff, (storeLen >> 8) & 0xff, 0x31, 0x50, 0x30,
    ...payload,
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,
  ];
}

test('escposBuilder embeds native GS ( k QR Code (Model 2, module 5/6, EC M) directly below 6-digit hero block', () => {
  for (const paperWidth of ['58mm', '80mm'] as const) {
    const moduleSize: 5 | 6 = paperWidth === '80mm' ? 6 : 5;
    const directQr = buildEscPosQrCodeBytes('110004', moduleSize);
    const expectedQrSeq = buildExpectedEscPosQrSequence('110004', moduleSize);
    assert.deepEqual(Array.from(directQr), expectedQrSeq);

    const bytes = buildEscPosTicket(SAMPLE_ENTRY_TICKET, {
      paperWidth,
      venueName: 'Wisata Alam Telaga Biru',
      footerMessage: 'Simpan karcis ini.',
    });

    const heroSeq = [
      ...ESC_POS_ALIGN_CENTER,
      ...ESC_POS_BOLD_ON,
      ...ESC_POS_TRIPLE_SIZE_ON,
      ...Array.from(new TextEncoder().encode('110004\n')),
      ...ESC_POS_NORMAL_SIZE,
      ...ESC_POS_BOLD_OFF,
    ];
    const heroIndex = findSubsequenceIndex(bytes, heroSeq);
    const qrIndex = findSubsequenceIndex(bytes, expectedQrSeq);
    const platIndex = findSubsequenceIndex(bytes, Array.from(new TextEncoder().encode('Plat Nomor')));

    assert.ok(heroIndex !== -1, 'Hero sequence must exist');
    assert.ok(qrIndex !== -1, `Native ESC/POS QR sequence (moduleSize ${moduleSize}) must exist`);
    assert.ok(qrIndex > heroIndex, 'QR Code must appear below Hero 6-digit ticket number');
    assert.ok(platIndex > qrIndex + expectedQrSeq.length - 1, 'QR Code must appear before detail lines');
  }
});

test('escposBuilder formats DISPENSER Opsi A (Umum) without plate number and with lost ticket fine', () => {
  for (const paperWidth of ['58mm', '80mm'] as const) {
    const moduleSize: 5 | 6 = paperWidth === '80mm' ? 6 : 5;
    const bytes = buildEscPosTicket(
      {
        ticketNumber: '220015',
        plateNumber: null,
        vehicleName: null,
        entryTimeFormatted: '10/12/26 15.30 WIB',
        amount: 0,
        entrySource: 'DISPENSER',
        isGeneralDispenser: true,
        lostTicketFine: 10000,
        receiptType: 'ENTRY',
      },
      {
        paperWidth,
        venueName: 'Wisata Alam Telaga Biru',
        footerMessage: 'Terima kasih atas kunjungan Anda.',
      }
    );

    assert.ok(containsSubsequence(bytes, buildExpectedEscPosQrSequence('220015', moduleSize)));

    const decoded = new TextDecoder().decode(bytes);
    const normalizedText = decoded.replace(/\s+/g, ' ');
    assert.ok(!decoded.includes('Plat Nomor'));
    assert.ok(decoded.includes('220015'));
    assert.ok(decoded.includes('Jenis'));
    assert.ok(decoded.includes('Ditentukan di Keluar'));
    assert.ok(normalizedText.includes('Tarif sesuai kendaraan di pintu keluar'));
    assert.ok(normalizedText.includes('SIMPAN KARCIS INI'));
    assert.ok(normalizedText.includes('KARCIS HILANG WAJIB TUNJUKKAN STNK'));
    assert.ok(normalizedText.includes('DENDA KARCIS HILANG: Rp 10.000'));
  }
});

test('escposBuilder formats DISPENSER Opsi B (Jalur Terkunci) with flat rate and without fine when lostTicketFine is 0', () => {
  for (const paperWidth of ['58mm', '80mm'] as const) {
    const moduleSize: 5 | 6 = paperWidth === '80mm' ? 6 : 5;
    const bytes = buildEscPosTicket(
      {
        ticketNumber: '330088',
        plateNumber: null,
        vehicleName: 'Motor',
        entryTimeFormatted: '10/12/26 15.30 WIB',
        amount: 2000,
        entrySource: 'DISPENSER',
        isGeneralDispenser: false,
        lostTicketFine: 0,
        receiptType: 'ENTRY',
      },
      {
        paperWidth,
        venueName: 'Wisata Alam Telaga Biru',
        footerMessage: 'Terima kasih atas kunjungan Anda.',
      }
    );

    assert.ok(containsSubsequence(bytes, buildExpectedEscPosQrSequence('330088', moduleSize)));

    const decoded = new TextDecoder().decode(bytes);
    const normalizedText = decoded.replace(/\s+/g, ' ');
    assert.ok(!decoded.includes('Plat Nomor'));
    assert.ok(!decoded.includes('Ditentukan di Keluar'));
    assert.ok(decoded.includes('Kendaraan'));
    assert.ok(decoded.includes('Motor'));
    assert.ok(decoded.includes('TARIF'));
    assert.ok(decoded.includes('Rp 2.000'));
    assert.ok(normalizedText.includes('SIMPAN KARCIS INI'));
    assert.ok(normalizedText.includes('KARCIS HILANG WAJIB TUNJUKKAN STNK'));
    assert.ok(!normalizedText.includes('DENDA KARCIS HILANG'));
  }
});

test('buildQrCodeSvgString and formatEntryDateTimeWib2DigitYear work 100% offline and synchronously', () => {
  const svg = buildQrCodeSvgString('120045', 112);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('width="112" height="112"'));
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes('aria-label="QR Karcis 120045"'));
  assert.ok(svg.includes('<rect '));
  assert.ok(svg.includes('<path fill="#000000" d="M'));
  assert.ok(!svg.includes('https://'));

  const fallbackSvg = buildQrCodeSvgString('   ', 104);
  assert.ok(fallbackSvg.includes('aria-label="QR Karcis 000000"'));
  assert.ok(fallbackSvg.includes('width="104" height="104"'));

  assert.equal(formatEntryDateTimeWib2DigitYear('2026-12-10T08:30:00.000Z'), '10/12/26 15.30 WIB');
});

test('buildBrowserPrintReceiptHtml renders offline SVG QR Code and hybrid STAFF/DISPENSER Opsi A/B layouts', () => {
  for (const paperWidth of ['58mm', '80mm'] as const) {
    const expectedQrSize = paperWidth === '80mm' ? '124' : '104';

    const staffHtml = buildBrowserPrintReceiptHtml(SAMPLE_ENTRY_TICKET, {
      mode: 'browser_kiosk',
      paperWidth,
      venueName: 'Wisata Alam Telaga Biru',
      footerMessage: 'Terima kasih.',
    });
    assert.ok(staffHtml.includes('<svg '));
    assert.ok(staffHtml.includes(`width="${expectedQrSize}" height="${expectedQrSize}"`));
    assert.ok(staffHtml.includes('aria-label="QR Karcis 110004"'));
    assert.ok(!staffHtml.includes('https://'));
    assert.ok(!staffHtml.replace('http://www.w3.org/2000/svg', '').includes('http://'));
    assert.ok(!/<img\b/i.test(staffHtml));
    assert.ok(staffHtml.indexOf('<svg ') > staffHtml.indexOf('>110004<'));
    assert.ok(staffHtml.includes('Plat Nomor'));

    const optionAHtml = buildBrowserPrintReceiptHtml(
      {
        ticketNumber: '220015',
        plateNumber: null,
        vehicleName: null,
        entryTimeFormatted: '10/12/26 15.30 WIB',
        amount: 0,
        entrySource: 'DISPENSER',
        isGeneralDispenser: true,
        lostTicketFine: 10000,
      },
      {
        mode: 'browser_kiosk',
        paperWidth,
        venueName: 'Wisata Alam Telaga Biru',
        footerMessage: 'Terima kasih.',
      }
    );
    assert.ok(optionAHtml.includes('<svg '));
    assert.ok(optionAHtml.includes('aria-label="QR Karcis 220015"'));
    assert.ok(!optionAHtml.includes('https://'));
    assert.ok(!optionAHtml.replace('http://www.w3.org/2000/svg', '').includes('http://'));
    assert.ok(!optionAHtml.includes('Plat Nomor'));
    assert.ok(optionAHtml.includes('Ditentukan di Keluar'));
    assert.ok(optionAHtml.includes('Tarif sesuai kendaraan di pintu keluar'));
    assert.ok(optionAHtml.includes('SIMPAN KARCIS INI • KARCIS HILANG WAJIB TUNJUKKAN STNK'));
    assert.ok(optionAHtml.includes('Denda karcis hilang: Rp 10.000'));

    const optionBHtml = buildBrowserPrintReceiptHtml(
      {
        ticketNumber: '330088',
        plateNumber: null,
        vehicleName: 'Motor',
        entryTimeFormatted: '10/12/26 15.30 WIB',
        amount: 2000,
        entrySource: 'DISPENSER',
        isGeneralDispenser: false,
        lostTicketFine: 0,
      },
      {
        mode: 'browser_kiosk',
        paperWidth,
        venueName: 'Wisata Alam Telaga Biru',
        footerMessage: 'Terima kasih.',
      }
    );
    assert.ok(optionBHtml.includes('<svg '));
    assert.ok(optionBHtml.includes('aria-label="QR Karcis 330088"'));
    assert.ok(!optionBHtml.includes('Plat Nomor'));
    assert.ok(!optionBHtml.includes('Ditentukan di Keluar'));
    assert.ok(optionBHtml.includes('Motor'));
    assert.ok(optionBHtml.includes('Rp 2.000'));
    assert.ok(optionBHtml.includes('SIMPAN KARCIS INI • KARCIS HILANG WAJIB TUNJUKKAN STNK'));
    assert.ok(!optionBHtml.includes('Denda karcis hilang:'));
  }
});

function withMockBrowserGlobals<T>(
  opts: {
    isDesktop?: boolean;
    initialStorage?: Record<string, string>;
    navigatorUsb?: {
      requestDevice: (options: { filters: Array<{ classCode?: number }> }) => Promise<unknown>;
      getDevices: () => Promise<unknown[]>;
    };
    fetchImpl?: typeof fetch;
  },
  fn: (storageMap: Map<string, string>) => Promise<T> | T
): Promise<T> {
  const storageMap = new Map<string, string>(Object.entries(opts.initialStorage ?? {}));
  const mockLocalStorage = {
    getItem: (key: string) => (storageMap.has(key) ? storageMap.get(key)! : null),
    setItem: (key: string, value: string) => {
      storageMap.set(key, String(value));
    },
    removeItem: (key: string) => {
      storageMap.delete(key);
    },
    clear: () => {
      storageMap.clear();
    },
  };

  const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevFetchDesc = Object.getOwnPropertyDescriptor(globalThis, 'fetch');

  const mockWindow: Record<string, unknown> = {
    localStorage: mockLocalStorage,
  };
  if (opts.isDesktop) {
    mockWindow.nomorParkirDesktop = {
      isDesktop: true,
      version: '1.0.0',
      bridgeUrl: 'http://127.0.0.1:3001',
    };
  }

  Object.defineProperty(globalThis, 'window', {
    value: mockWindow,
    configurable: true,
    writable: true,
  });

  if (opts.navigatorUsb !== undefined) {
    Object.defineProperty(globalThis, 'navigator', {
      value: { usb: opts.navigatorUsb },
      configurable: true,
      writable: true,
    });
  }

  if (opts.fetchImpl !== undefined) {
    Object.defineProperty(globalThis, 'fetch', {
      value: opts.fetchImpl,
      configurable: true,
      writable: true,
    });
  }

  return Promise.resolve()
    .then(() => fn(storageMap))
    .finally(() => {
      if (prevWindowDesc) {
        Object.defineProperty(globalThis, 'window', prevWindowDesc);
      } else {
        delete (globalThis as Record<string, unknown>).window;
      }
      if (opts.navigatorUsb !== undefined) {
        if (prevNavDesc) {
          Object.defineProperty(globalThis, 'navigator', prevNavDesc);
        } else {
          delete (globalThis as Record<string, unknown>).navigator;
        }
      }
      if (opts.fetchImpl !== undefined) {
        if (prevFetchDesc) {
          Object.defineProperty(globalThis, 'fetch', prevFetchDesc);
        } else {
          delete (globalThis as Record<string, unknown>).fetch;
        }
      }
    });
}

test('Desktop App auto-redirects legacy saved webusb config to HARDWARE_BRIDGE and normalizes on save', async () => {
  await withMockBrowserGlobals(
    {
      isDesktop: true,
      initialStorage: {
        nomor_parkir_printer_config: JSON.stringify({
          mode: 'webusb',
          paperWidth: '80mm',
          venueName: 'PARKIR DESKTOP',
          footerMessage: 'Terima kasih.',
        }),
      },
    },
    (storageMap) => {
      assert.equal(hasSavedWebUsbModeOnDesktop(), true);

      const loaded = loadPrinterConfig();
      assert.equal(loaded.mode, 'HARDWARE_BRIDGE');
      assert.equal(loaded.paperWidth, '80mm');
      assert.equal(loaded.venueName, 'PARKIR DESKTOP');

      savePrinterConfig({ ...loaded, mode: 'webusb' });
      const persisted = JSON.parse(storageMap.get('nomor_parkir_printer_config') ?? '{}') as {
        mode?: string;
      };
      assert.equal(persisted.mode, 'HARDWARE_BRIDGE');
      assert.equal(hasSavedWebUsbModeOnDesktop(), false);
    }
  );
});

test('Desktop App connectWebUsbPrinter never calls navigator.usb.requestDevice and explains Local Hardware Bridge', async () => {
  let requestDeviceCalled = false;
  await withMockBrowserGlobals(
    {
      isDesktop: true,
      navigatorUsb: {
        requestDevice: async () => {
          requestDeviceCalled = true;
          throw new Error("Failed to execute 'requestDevice' on 'USB': No device selected.");
        },
        getDevices: async () => [],
      },
    },
    async () => {
      const res = await connectWebUsbPrinter();
      assert.equal(requestDeviceCalled, false);
      assert.equal(res.ok, false);
      assert.match(res.message, /Local Hardware Bridge/i);
      assert.doesNotMatch(res.message, /No device selected/i);
    }
  );
});

test('Desktop App connectPrinterDevice("webusb") redirects to Local Hardware Bridge status check', async () => {
  const fetchedUrls: string[] = [];
  await withMockBrowserGlobals(
    {
      isDesktop: true,
      fetchImpl: (async (input: RequestInfo | URL) => {
        fetchedUrls.push(String(input));
        return new Response(
          JSON.stringify({
            ok: true,
            printer: { mode: 'usb', target: 'POS-58 Thermal' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    },
    async () => {
      const res = await connectPrinterDevice('webusb');
      assert.equal(res.ok, true);
      assert.equal(fetchedUrls[0], 'http://127.0.0.1:3001/api/status');
      assert.match(res.message, /dialihkan otomatis ke Local Hardware Bridge/i);
      assert.match(res.message, /POS-58 Thermal/);
    }
  );
});

test('Desktop App printParkingTicket with mode webusb routes to Local Hardware Bridge without WebUSB', async () => {
  let requestDeviceCalled = false;
  const fetchedUrls: string[] = [];
  await withMockBrowserGlobals(
    {
      isDesktop: true,
      navigatorUsb: {
        requestDevice: async () => {
          requestDeviceCalled = true;
          throw new Error("Failed to execute 'requestDevice' on 'USB': No device selected.");
        },
        getDevices: async () => [],
      },
      fetchImpl: (async (input: RequestInfo | URL) => {
        fetchedUrls.push(String(input));
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    },
    async () => {
      const res = await printParkingTicket(SAMPLE_ENTRY_TICKET, {
        mode: 'webusb',
        paperWidth: '58mm',
        venueName: 'WISATA ALAM TELAGA BIRU',
        footerMessage: 'Terima kasih.',
      });
      assert.equal(requestDeviceCalled, false);
      assert.equal(res.ok, true);
      assert.equal(fetchedUrls[0], 'http://127.0.0.1:3001/api/printer/print');
      assert.match(res.message, /Local Hardware Bridge/i);
    }
  );
});

test('Browser mode preserves webusb config and maps NotFoundError / No device selected to friendly Indonesian message', async () => {
  await withMockBrowserGlobals(
    {
      isDesktop: false,
      initialStorage: {
        nomor_parkir_printer_config: JSON.stringify({
          mode: 'webusb',
          paperWidth: '58mm',
          venueName: 'PARKIR BROWSER',
          footerMessage: 'Terima kasih.',
        }),
      },
      navigatorUsb: {
        requestDevice: async () => {
          const err = new Error("Failed to execute 'requestDevice' on 'USB': No device selected.");
          err.name = 'NotFoundError';
          throw err;
        },
        getDevices: async () => [],
      },
    },
    async () => {
      assert.equal(hasSavedWebUsbModeOnDesktop(), false);
      const loaded = loadPrinterConfig();
      assert.equal(loaded.mode, 'webusb');

      const res = await connectWebUsbPrinter();
      assert.equal(res.ok, false);
      assert.match(res.message, /Tidak ada Printer USB yang dipilih/i);
      assert.doesNotMatch(res.message, /requestDevice/i);
    }
  );
});

test('escposBuilder supports barcodeMode code128 (GS k 73 {B) and both (QR + Code 128)', () => {
  const ticketCode = '110004';
  const ticketBytes = Array.from(new TextEncoder().encode(ticketCode));
  const code128Header = [0x1d, 0x6b, 0x49];
  const code128SetBSeq = [
    ...ESC_POS_CODE128_HEIGHT,
    ...ESC_POS_CODE128_WIDTH,
    ...ESC_POS_CODE128_HRI_NONE,
    0x1d,
    0x6b,
    0x49,
    ticketBytes.length + 2,
    0x7b,
    0x42,
    ...ticketBytes,
  ];
  const qrPrefix = [0x1d, 0x28, 0x6b];

  assert.deepEqual(Array.from(buildEscPosCode128Bytes(ticketCode)), code128SetBSeq);

  const code128Only = buildEscPosTicket(SAMPLE_ENTRY_TICKET, {
    paperWidth: '58mm',
    venueName: 'Wisata Alam Telaga Biru',
    footerMessage: 'Simpan karcis ini.',
    barcodeMode: 'code128',
  });
  assert.ok(containsSubsequence(code128Only, code128Header));
  assert.ok(containsSubsequence(code128Only, code128SetBSeq));
  assert.ok(!containsSubsequence(code128Only, qrPrefix));

  const bothMode = buildEscPosTicket(SAMPLE_ENTRY_TICKET, {
    paperWidth: '80mm',
    venueName: 'Wisata Alam Telaga Biru',
    footerMessage: 'Simpan karcis ini.',
    barcodeMode: 'both',
  });
  const qrIdx = findSubsequenceIndex(bothMode, buildExpectedEscPosQrSequence(ticketCode, 6));
  const code128Idx = findSubsequenceIndex(bothMode, code128SetBSeq);
  assert.ok(qrIdx !== -1, 'Expected QR sequence in barcodeMode both');
  assert.ok(code128Idx !== -1, 'Expected Code 128 sequence in barcodeMode both');
  assert.ok(code128Idx > qrIdx, 'Expected Code 128 after QR in barcodeMode both');
});

test('loadPrinterConfig and shouldAutoConnectBridge normalize legacy local_bridge and detect AUTO_GATE_BRIDGE', async () => {
  await withMockBrowserGlobals(
    {
      isDesktop: false,
      initialStorage: {
        nomor_parkir_printer_config: JSON.stringify({
          mode: 'local_bridge',
          paperWidth: '58mm',
          venueName: 'LEGACY BRIDGE SITE',
          footerMessage: 'Simpan karcis.',
        }),
      },
    },
    () => {
      const loaded = loadPrinterConfig();
      assert.equal(loaded.mode, 'HARDWARE_BRIDGE');
      assert.equal(loaded.barcodeMode, 'qr');
      assert.equal(shouldAutoConnectBridge(), true);
    }
  );

  await withMockBrowserGlobals(
    {
      isDesktop: false,
      initialStorage: {
        nomor_parkir_printer_config: JSON.stringify({
          mode: 'browser_kiosk',
          paperWidth: '58mm',
          venueName: 'BROWSER SITE',
          footerMessage: 'Simpan karcis.',
        }),
        nomor_parkir_dispenser_config: JSON.stringify({
          deviceMode: 'AUTO_GATE_BRIDGE',
        }),
      },
    },
    () => {
      assert.equal(shouldAutoConnectBridge(), true);
    }
  );

  await withMockBrowserGlobals(
    {
      isDesktop: false,
      initialStorage: {
        nomor_parkir_printer_config: JSON.stringify({
          mode: 'browser_kiosk',
          paperWidth: '58mm',
          venueName: 'STAFF SITE',
          footerMessage: 'Simpan karcis.',
        }),
        nomor_parkir_dispenser_config: JSON.stringify({
          deviceMode: 'STAFF',
        }),
      },
    },
    () => {
      assert.equal(shouldAutoConnectBridge(), false);
    }
  );
});
