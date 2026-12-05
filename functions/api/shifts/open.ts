import type { OpenShiftPayload, ShiftRecord } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<OpenShiftPayload>;
  try {
    body = (await context.request.json()) as Partial<OpenShiftPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const openingCash =
    typeof body.opening_cash === 'number' ? Math.trunc(body.opening_cash) : Number.NaN;
  if (!Number.isFinite(openingCash) || openingCash < 0) {
    return errorResponse('Saldo kas awal harus berupa angka >= 0.', 400);
  }

  const existingOpen = await context.env.DB.prepare(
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
     WHERE s.user_id = ? AND s.status = 'OPEN'
     ORDER BY s.id DESC LIMIT 1`
  )
    .bind(auth.user.id)
    .first<ShiftRecord>();

  if (existingOpen) {
    return errorResponse('Anda masih memiliki shift berstatus OPEN yang belum ditutup.', 409, {
      activeShift: existingOpen,
    });
  }

  const openedAt = new Date().toISOString();
  const inserted = await context.env.DB.prepare(
    `INSERT INTO shifts (user_id, opened_at, opening_cash, expected_cash, expected_qris, vip_count, status)
     VALUES (?, ?, ?, ?, 0, 0, 'OPEN')
     RETURNING id`
  )
    .bind(auth.user.id, openedAt, openingCash, openingCash)
    .first<{ id: number }>();

  if (!inserted) {
    return errorResponse('Gagal membuka shift baru.', 500);
  }

  const shift = await context.env.DB.prepare(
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
    .bind(inserted.id)
    .first<ShiftRecord>();

  if (!shift) {
    return errorResponse('Shift tidak ditemukan setelah dibuat.', 500);
  }

  return jsonResponse({ shift }, 201);
};
