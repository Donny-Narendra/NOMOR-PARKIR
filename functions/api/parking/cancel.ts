import type {
  CancelParkingPayload,
  ExceptionAuditLogItem,
  ParkingTransaction,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<CancelParkingPayload>;
  try {
    body = (await context.request.json()) as Partial<CancelParkingPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const transactionId =
    typeof body.transaction_id === 'string' ? body.transaction_id.trim() : '';
  const reasonCategory =
    typeof body.reason_category === 'string' ? body.reason_category.trim() : '';
  const reasonNotes = typeof body.reason_notes === 'string' ? body.reason_notes.trim() : '';

  if (!transactionId) {
    return errorResponse('ID transaksi wajib diisi.', 400);
  }
  if (!reasonCategory) {
    return errorResponse('Alasan pembatalan wajib dipilih.', 400);
  }
  if (reasonCategory === 'Lainnya' && reasonNotes.length < 5) {
    return errorResponse(
      'Catatan alasan "Lainnya" wajib diisi minimal 5 karakter.',
      400
    );
  }

  const existing = await context.env.DB.prepare(
    `SELECT
       pt.id,
       pt.ticket_number,
       pt.plate_number,
       pt.vehicle_type_id,
       vt.name AS vehicle_name,
       COALESCE(vt.flat_rate, 0) AS flat_rate,
       vt.shortcut_key,
       pt.entry_source,
       pt.entry_time,
       pt.exit_time,
       pt.entry_shift_id,
       pt.exit_shift_id,
       pt.status,
       pt.payment_method,
       pt.amount,
       pt.is_vip,
       pt.vip_reason,
       pt.cancel_reason,
       pt.cancelled_by,
       pt.cancelled_at,
       pt.billing_month,
       pt.created_at
     FROM parking_transactions pt
     LEFT JOIN vehicle_types vt ON vt.id = pt.vehicle_type_id
     WHERE pt.id = ? LIMIT 1`
  )
    .bind(transactionId)
    .first<ParkingTransaction>();

  if (!existing) {
    return errorResponse('Transaksi parkir tidak ditemukan.', 404);
  }

  if (existing.status === 'CANCELLED') {
    return errorResponse('Transaksi ini sudah dibatalkan sebelumnya.', 409);
  }

  if (auth.user.role === 'PETUGAS' && existing.status !== 'PARKED') {
    return errorResponse(
      'Petugas hanya dapat membatalkan transaksi yang masih berstatus PARKED.',
      403
    );
  }

  if (existing.status !== 'PARKED' && existing.status !== 'COMPLETED') {
    return errorResponse('Status transaksi tidak valid untuk dibatalkan.', 409);
  }

  const nowIso = new Date().toISOString();
  const formattedCancelReason = reasonNotes
    ? `${reasonCategory}: ${reasonNotes}`
    : reasonCategory;

  const isSupervisorOrAdmin =
    auth.user.role === 'PENGAWAS' || auth.user.role === 'ADMIN';
  const reviewStatus = isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW';
  const reviewedBy = isSupervisorOrAdmin ? auth.user.id : null;
  const reviewedByName = isSupervisorOrAdmin ? auth.user.full_name : null;
  const reviewedAt = isSupervisorOrAdmin ? nowIso : null;

  const auditId = crypto.randomUUID();
  const shiftIdNum =
    typeof existing.exit_shift_id === 'number'
      ? existing.exit_shift_id
      : typeof existing.entry_shift_id === 'number'
        ? existing.entry_shift_id
        : null;

  const updateTxStmt = context.env.DB.prepare(
    `UPDATE parking_transactions
     SET status = 'CANCELLED',
         amount = 0,
         cancel_reason = ?,
         cancelled_by = ?,
         cancelled_at = ?
     WHERE id = ? AND status IN ('PARKED', 'COMPLETED')`
  ).bind(formattedCancelReason, auth.user.id, nowIso, transactionId);

  const insertAuditStmt = context.env.DB.prepare(
    `INSERT OR IGNORE INTO exception_audit_logs (
       id, transaction_id, ticket_number, plate_number, vehicle_type_name,
       normal_rate, action_type, reason_category, reason_notes, shift_id,
       actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
       reviewed_at, review_notes, billing_month, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'CANCELLED', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
  ).bind(
    auditId,
    existing.id,
    existing.ticket_number,
    existing.plate_number ?? '-',
    existing.vehicle_name ?? 'Ditentukan di Keluar',
    existing.flat_rate,
    reasonCategory,
    reasonNotes || null,
    shiftIdNum,
    auth.user.id,
    auth.user.full_name,
    reviewStatus,
    reviewedBy,
    reviewedByName,
    reviewedAt,
    existing.billing_month,
    nowIso
  );

  const batchResults = await context.env.DB.batch([updateTxStmt, insertAuditStmt]);
  const txChanges = batchResults[0]?.meta?.changes ?? 0;

  if (txChanges === 0) {
    return errorResponse('Transaksi gagal dibatalkan karena status berubah.', 409);
  }

  const updatedTransaction: ParkingTransaction = {
    ...existing,
    status: 'CANCELLED',
    amount: 0,
    cancel_reason: formattedCancelReason,
    cancelled_by: auth.user.id,
    cancelled_at: nowIso,
  };

  const auditLog: ExceptionAuditLogItem = {
    id: auditId,
    transaction_id: existing.id,
    ticket_number: existing.ticket_number,
    plate_number: existing.plate_number ?? '-',
    vehicle_type_name: existing.vehicle_name ?? 'Ditentukan di Keluar',
    normal_rate: existing.flat_rate,
    action_type: 'CANCELLED',
    reason_category: reasonCategory,
    reason_notes: reasonNotes || null,
    shift_id: shiftIdNum,
    actor_user_id: auth.user.id,
    actor_name: auth.user.full_name,
    review_status: reviewStatus,
    reviewed_by: reviewedBy,
    reviewed_by_name: reviewedByName,
    reviewed_at: reviewedAt,
    review_notes: null,
    billing_month: existing.billing_month,
    created_at: nowIso,
  };

  return jsonResponse({ transaction: updatedTransaction, audit_log: auditLog }, 200);
};
