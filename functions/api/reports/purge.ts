import type { PurgePayload, PurgeResponse } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

interface SummaryCountRow {
  cnt: number | null;
}

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<PurgePayload>;
  try {
    body = (await context.request.json()) as Partial<PurgePayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const billingMonth =
    typeof body.billing_month === 'string' ? body.billing_month.trim() : '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth)) {
    return errorResponse('Format billing_month harus YYYY-MM.', 400);
  }

  // Safeguard 1: Reject current month or future months
  const currentMonth = new Date().toISOString().slice(0, 7);
  if (billingMonth >= currentMonth) {
    return errorResponse(
      'Dilarang menghapus rincian bulan berjalan atau bulan mendatang.',
      400
    );
  }

  // Safeguard 2: Verify the month has been rolled up into monthly_summaries
  const summaryCheck = await context.env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM monthly_summaries WHERE billing_month = ?'
  )
    .bind(billingMonth)
    .first<SummaryCountRow>();

  if ((summaryCheck?.cnt ?? 0) === 0) {
    return errorResponse('Bulan ini belum dilakukan Tutup Buku Bulanan', 409);
  }

  // Safeguard 3: Safely delete only non-PARKED rows in parking_transactions
  const deleteResult = await context.env.DB.prepare(
    "DELETE FROM parking_transactions WHERE billing_month = ? AND status != 'PARKED'"
  )
    .bind(billingMonth)
    .run();

  const deletedRows = deleteResult.meta.changes ?? 0;

  // Safeguard 4: Return structured confirmation payload
  const responseBody: PurgeResponse = {
    success: true,
    billing_month: billingMonth,
    deleted_rows: deletedRows,
  };

  return jsonResponse(responseBody, 200);
};
