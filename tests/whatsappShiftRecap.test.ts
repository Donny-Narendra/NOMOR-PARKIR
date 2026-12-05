import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildShiftRecapText,
  buildWhatsAppShareUrl,
  formatRupiahId,
  type ShiftRecapInput,
} from '../src/utils/whatsappShiftRecap';

function makeBaseShift(overrides: Partial<ShiftRecapInput> = {}): ShiftRecapInput {
  return {
    id: 14,
    user_full_name: 'Budi Santoso',
    opened_at: '2026-12-05T07:00:00+07:00',
    closed_at: '2026-12-05T15:30:00+07:00',
    opening_cash: 100_000,
    expected_cash: 850_000,
    actual_cash: 850_000,
    expected_qris: 320_000,
    vip_count: 3,
    status: 'VERIFIED',
    verified_by_name: 'Siti Pengawas',
    notes: null,
    cancelled_count: 2,
    ...overrides,
  };
}

test('formatRupiahId formats positive, zero, and negative amounts cleanly', () => {
  assert.equal(formatRupiahId(850_000), 'Rp 850.000');
  assert.equal(formatRupiahId(0), 'Rp 0');
  assert.equal(formatRupiahId(-5_000), '-Rp 5.000');
});

test('buildShiftRecapText formats negative variance, totals, VIP, and cancelled counts', () => {
  const shift = makeBaseShift({
    expected_cash: 850_000,
    actual_cash: 845_000,
    expected_qris: 150_000,
    vip_count: 4,
    cancelled_count: 2,
    notes: 'Kurang 1 lembar 5rb saat kembalian',
  });

  const text = buildShiftRecapText(shift, 'Wisata Telaga Biru');

  assert.match(text, /\*REKAP TUTUP SHIFT PARKIR\*/);
  assert.match(text, /\*Wisata Telaga Biru\*/);
  assert.match(text, /Status: VERIFIED \(Verifikator: Siti Pengawas\)/);
  assert.match(text, /Tunai Sistem: Rp 850\.000/);
  assert.match(text, /Tunai Fisik: Rp 845\.000/);
  assert.match(text, /Selisih Kas: -Rp 5\.000 \(KURANG\)/);
  assert.match(text, /\*Total Pendapatan \(Tunai Sistem \+ QRIS\): Rp 1\.000\.000\*/);
  assert.match(text, /Karcis VIP\/Gratis: 4 karcis/);
  assert.match(text, /Karcis Dibatalkan: 2 karcis/);
  assert.match(text, /\*Catatan:\* Kurang 1 lembar 5rb saat kembalian/);
});

test('buildShiftRecapText handles zero/positive/null variance, default cancelled_count, fallback placeName, and empty notes', () => {
  const zeroVarianceText = buildShiftRecapText(
    makeBaseShift({ actual_cash: 850_000, cancelled_count: undefined, notes: '   ' }),
    '   '
  );
  assert.match(zeroVarianceText, /\*NOMOR-PARKIR\*/);
  assert.match(zeroVarianceText, /Selisih Kas: Rp 0 \(COCOK\)/);
  assert.match(zeroVarianceText, /Karcis Dibatalkan: 0 karcis/);
  assert.equal(zeroVarianceText.includes('*Catatan:*'), false);

  const positiveVarianceText = buildShiftRecapText(
    makeBaseShift({ expected_cash: 850_000, actual_cash: 860_000 }),
    'Telaga Biru'
  );
  assert.match(positiveVarianceText, /Selisih Kas: \+Rp 10\.000 \(LEBIH\)/);

  const nullActualText = buildShiftRecapText(
    makeBaseShift({ actual_cash: null, closed_at: null, status: 'OPEN', verified_by_name: null }),
    'Telaga Biru'
  );
  assert.match(nullActualText, /Tunai Fisik: -/);
  assert.match(nullActualText, /Selisih Kas: -/);
  assert.match(nullActualText, /Status: OPEN$/m);
});

test('buildWhatsAppShareUrl safely encodes ampersands, plus signs, and newlines', () => {
  const message = 'Shift A & B\nTotal + QRIS: Rp 850.000\nCatatan: OK + aman & cocok';
  const url = buildWhatsAppShareUrl(message);

  assert.equal(url.startsWith('https://wa.me/?text='), true);
  assert.equal(url.includes('%26'), true);
  assert.equal(url.includes('%2B'), true);
  assert.equal(url.includes('%0A'), true);

  const encodedPart = url.slice('https://wa.me/?text='.length);
  assert.equal(encodedPart.includes('&'), false);
  assert.equal(encodedPart.includes('+'), false);
  assert.equal(decodeURIComponent(encodedPart), message);
});
