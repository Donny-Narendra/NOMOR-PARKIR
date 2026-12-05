import type { ReprintParkingPayload, ReprintParkingResponse } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<ReprintParkingPayload>;
  try {
    body = (await context.request.json()) as Partial<ReprintParkingPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const transactionId =
    typeof body.transaction_id === 'string' ? body.transaction_id.trim() : '';

  if (!transactionId) {
    return errorResponse('ID transaksi wajib diisi.', 400);
  }

  const result = await context.env.DB.prepare(
    `UPDATE parking_transactions
     SET reprint_count = reprint_count + 1
     WHERE id = ? AND status = 'PARKED'`
  )
    .bind(transactionId)
    .run();

  const updated = (result.meta?.changes ?? 0) > 0;
  const payload: ReprintParkingResponse = {
    ok: true,
    transaction_id: transactionId,
    updated,
  };

  return jsonResponse(payload, 200);
};
