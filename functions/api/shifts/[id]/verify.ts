import type { ShiftRecord } from '../../../../src/types/domain';
import { requireRoles } from '../../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../../_lib/types';

export const onRequestPost = async (
  context: ApiContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS']);
  if (!auth.ok) {
    return auth.response;
  }

  const rawId = context.params['id'];
  const idStr = Array.isArray(rawId) ? rawId[0] : rawId;
  const shiftId = Number.parseInt(idStr ?? '', 10);
  if (!Number.isFinite(shiftId) || shiftId <= 0) {
    return errorResponse('ID shift tidak valid.', 400);
  }

  const existing = await context.env.DB.prepare(
    'SELECT id, status FROM shifts WHERE id = ? LIMIT 1'
  )
    .bind(shiftId)
    .first<{ id: number; status: ShiftRecord['status'] }>();

  if (!existing) {
    return errorResponse('Shift tidak ditemukan.', 404);
  }

  if (existing.status !== 'CLOSED') {
    return errorResponse('Hanya shift berstatus CLOSED yang dapat diverifikasi.', 409);
  }

  await context.env.DB.prepare(
    "UPDATE shifts SET status = 'VERIFIED', verified_by = ? WHERE id = ? AND status = 'CLOSED'"
  )
    .bind(auth.user.id, shiftId)
    .run();

  const verifiedShift = await context.env.DB.prepare(
    `SELECT
       s.id,
       s.user_id,
       u.full_name AS user_full_name,
       s.opened_at,
       s.closed_at,
       s.opening_cash,
       s.expected_cash,
       s.actual_cash,
       s.expected_qris,
       s.vip_count,
       s.status,
       s.verified_by,
       v.full_name AS verified_by_name,
       s.notes
     FROM shifts s
     INNER JOIN users u ON u.id = s.user_id
     LEFT JOIN users v ON v.id = s.verified_by
     WHERE s.id = ? LIMIT 1`
  )
    .bind(shiftId)
    .first<ShiftRecord>();

  if (!verifiedShift) {
    return errorResponse('Shift tidak ditemukan setelah verifikasi.', 500);
  }

  return jsonResponse({ shift: verifiedShift }, 200);
};
