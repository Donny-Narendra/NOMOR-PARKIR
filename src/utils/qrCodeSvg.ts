import * as QRCode from 'qrcode';

function escapeXmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates an offline, crisp black-and-white inline SVG QR code string synchronously.
 * Uses Error Correction Level M and a 2-module white quiet zone for reliable thermal scanning.
 */
export function buildQrCodeSvgString(content: string, pixelSize = 112): string {
  const normalizedContent = content.trim() || '000000';
  const safePixelSize =
    Number.isFinite(pixelSize) && pixelSize > 0 ? Math.round(pixelSize) : 112;

  const qr = QRCode.create(normalizedContent, {
    errorCorrectionLevel: 'M',
  });

  const moduleCount = qr.modules.size;
  const quietZone = 2;
  const viewBoxSize = moduleCount + quietZone * 2;
  const pathSegments: string[] = [];

  for (let row = 0; row < moduleCount; row += 1) {
    let col = 0;
    while (col < moduleCount) {
      if (qr.modules.get(row, col) !== 0) {
        const startCol = col;
        while (col < moduleCount && qr.modules.get(row, col) !== 0) {
          col += 1;
        }
        const runLength = col - startCol;
        pathSegments.push(
          `M${startCol + quietZone},${row + quietZone}h${runLength}v1h-${runLength}z`
        );
      } else {
        col += 1;
      }
    }
  }

  const pathData = pathSegments.join('');
  const escapedLabel = escapeXmlAttribute(normalizedContent);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" width="${safePixelSize}" height="${safePixelSize}" shape-rendering="crispEdges" role="img" aria-label="QR Karcis ${escapedLabel}"><rect width="${viewBoxSize}" height="${viewBoxSize}" fill="#FFFFFF"/><path fill="#000000" d="${pathData}"/></svg>`;
}

const WIB_2DIGIT_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  hourCycle: 'h23',
});

/**
 * Formats an ISO timestamp or Date as "DD/MM/YY HH.mm WIB" in Asia/Jakarta timezone.
 */
export function formatEntryDateTimeWib2DigitYear(isoOrDate: string | Date): string {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    return typeof isoOrDate === 'string' ? isoOrDate.trim() || '-' : '-';
  }

  const parts = WIB_2DIGIT_FORMATTER.formatToParts(date);
  const lookup: Record<string, string> = {};
  for (const part of parts) {
    lookup[part.type] = part.value;
  }

  const day = lookup.day ?? '01';
  const month = lookup.month ?? '01';
  const year = lookup.year ?? '00';
  const hour = lookup.hour === '24' ? '00' : (lookup.hour ?? '00');
  const minute = lookup.minute ?? '00';

  return `${day}/${month}/${year} ${hour}.${minute} WIB`;
}
