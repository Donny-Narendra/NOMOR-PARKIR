import type {
  ResetTransactionsPayload,
  ResetTransactionsResponse,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

const REQUIRED_CONFIRMATION_TEXT = 'RESET TRANSAKSI';

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<ResetTransactionsPayload>;
  try {
    body = (await context.request.json()) as Partial<ResetTransactionsPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const confirmationText =
    typeof body.confirmation_text === 'string'
      ? body.confirmation_text.trim().toUpperCase()
      : '';

  if (confirmationText !== REQUIRED_CONFIRMATION_TEXT) {
    return errorResponse(
      `Konfirmasi tidak sesuai. Ketik "${REQUIRED_CONFIRMATION_TEXT}" untuk melanjutkan.`,
      400
    );
  }

  // Delete in FK-safe order inside a single atomic D1 batch.
  // Master tables (users, vehicle_types, app_settings) remain untouched.
  const results = await context.env.DB.batch([
    context.env.DB.prepare('DELETE FROM exception_audit_logs'),
    context.env.DB.prepare('DELETE FROM parking_transactions'),
    context.env.DB.prepare('DELETE FROM monthly_summaries'),
    context.env.DB.prepare('DELETE FROM shifts'),
  ]);

  const responseBody: ResetTransactionsResponse = {
    success: true,
    deleted: {
      exception_audit_logs: results[0]?.meta?.changes ?? 0,
      parking_transactions: results[1]?.meta?.changes ?? 0,
      monthly_summaries: results[2]?.meta?.changes ?? 0,
      shifts: results[3]?.meta?.changes ?? 0,
    },
  };

  return jsonResponse<ResetTransactionsResponse>(responseBody, 200);
};
