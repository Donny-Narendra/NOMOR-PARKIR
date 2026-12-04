import type { CloseShiftPayload, ShiftRecord } from '../../../../src/types/domain';
import { requireRoles } from '../../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../../_lib/types';
import { computeLiveShiftTotals } from '../index';

export const onRequestPost = async (
  context: ApiContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  const rawId = context.params['id'];
  const idStr = Array.isArray(rawId) ? rawId[0] : rawId;
  const shiftId = Number.parseInt(idStr ?? '', 10);
  if (!Number.isFinite(shiftId) || shiftId <= 0) {
    return errorResponse('ID shift tidak valid.', 400);
  }

  let body: Partial<CloseShiftPayload>;
  try {
    body = (await context.request.json()) as Partial<CloseShiftPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const actualCash =
    typeof body.actual_cash === 'number' ? Math.trunc(body.actual_cash) : Number.NaN;
  if (!Number.isFinite(actualCash) || actualCash < 0) {
    return errorResponse('Uang tunai fisik di laci harus berupa angka >= 0.', 400);
  }

  const notes = typeof body.notes === 'string' && body.notes.trim().length > 0
    ? body.notes.trim()
    : null;

  const existing = await context.env.DB.prepare(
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
       NULL AS verified_by_name,
       s.notes
     FROM shifts s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.id = ? LIMIT 1`
  )
    .bind(shiftId)
    .first<ShiftRecord>();

  if (!existing) {
    return errorResponse('Shift tidak ditemukan.', 404);
  }

  if (existing.user_id !== auth.user.id && auth.user.role !== 'ADMIN') {
    return errorResponse('Anda hanya dapat menutup shift milik Anda sendiri.', 403);
  }

  if (existing.status !== 'OPEN') {
    return errorResponse('Shift ini sudah ditutup sebelumnya.', 409);
  }

  const liveTotals = await computeLiveShiftTotals(context.env.DB, existing);
  const closedAt = new Date().toISOString();

  await context.env.DB.prepare(
    `UPDATE shifts
     SET closed_at = ?,
         expected_cash = ?,
         actual_cash = ?,
         expected_qris = ?,
         vip_count = ?,
         notes = ?,
         status = 'CLOSED'
     WHERE id = ?`
  )
    .bind(
      closedAt,
      liveTotals.expected_cash,
      actualCash,
      liveTotals.expected_qris,
      liveTotals.vip_count,
      notes,
      shiftId
    )
    .run();

  const updated: ShiftRecord = {
    ...liveTotals,
    closed_at: closedAt,
    actual_cash: actualCash,
    notes,
    status: 'CLOSED',
  };

  return jsonResponse({ shift: updated }, 200);
};
