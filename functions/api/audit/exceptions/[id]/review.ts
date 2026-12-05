import type {
  ExceptionAuditLogItem,
  ReviewExceptionPayload,
} from '../../../../../src/types/domain';
import { requireRoles } from '../../../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../../../_lib/types';

export const onRequestPost = async (
  context: ApiContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS']);
  if (!auth.ok) {
    return auth.response;
  }

  const auditId = typeof context.params.id === 'string' ? context.params.id.trim() : '';
  if (!auditId) {
    return errorResponse('ID log audit wajib diisi.', 400);
  }

  let body: Partial<ReviewExceptionPayload>;
  try {
    body = (await context.request.json()) as Partial<ReviewExceptionPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  if (body.review_status !== 'APPROVED' && body.review_status !== 'FLAGGED') {
    return errorResponse('review_status harus APPROVED atau FLAGGED.', 400);
  }

  const reviewNotes =
    typeof body.review_notes === 'string' && body.review_notes.trim().length > 0
      ? body.review_notes.trim()
      : null;
  const nowIso = new Date().toISOString();

  const updateRes = await context.env.DB.prepare(
    `UPDATE exception_audit_logs
     SET review_status = ?,
         reviewed_by = ?,
         reviewed_by_name = ?,
         reviewed_at = ?,
         review_notes = ?
     WHERE id = ?`
  )
    .bind(
      body.review_status,
      auth.user.id,
      auth.user.full_name,
      nowIso,
      reviewNotes,
      auditId
    )
    .run();

  if ((updateRes.meta?.changes ?? 0) === 0) {
    return errorResponse('Entri log audit tidak ditemukan.', 404);
  }

  const updated = await context.env.DB.prepare(
    `SELECT
       id,
       transaction_id,
       ticket_number,
       plate_number,
       vehicle_type_name,
       normal_rate,
       action_type,
       reason_category,
       reason_notes,
       shift_id,
       actor_user_id,
       actor_name,
       review_status,
       reviewed_by,
       reviewed_by_name,
       reviewed_at,
       review_notes,
       billing_month,
       created_at
     FROM exception_audit_logs
     WHERE id = ? LIMIT 1`
  )
    .bind(auditId)
    .first<ExceptionAuditLogItem>();

  if (!updated) {
    return errorResponse('Entri log audit tidak ditemukan.', 404);
  }

  return jsonResponse({ item: updated }, 200);
};
