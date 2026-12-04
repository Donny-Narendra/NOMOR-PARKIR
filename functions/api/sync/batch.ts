import type {
  ParkingTransaction,
  PaymentMethod,
  ShiftRecord,
  SyncBatchFailedItem,
  SyncBatchPayload,
  SyncQueueItem,
  VehicleType,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';
import { computeLiveShiftTotals } from '../shifts/index';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidPaymentMethod(method: unknown): method is PaymentMethod {
  return method === 'CASH' || method === 'QRIS' || method === 'VIP';
}

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<SyncBatchPayload>;
  try {
    body = (await context.request.json()) as Partial<SyncBatchPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  if (!Array.isArray(body.items)) {
    return errorResponse('Field items harus berupa array.', 400);
  }

  const openShiftRow = await context.env.DB.prepare(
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

  const latestShiftRow =
    openShiftRow ??
    (await context.env.DB.prepare(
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
       WHERE s.user_id = ?
       ORDER BY s.id DESC LIMIT 1`
    )
      .bind(auth.user.id)
      .first<ShiftRecord>());

  const syncedKeys: string[] = [];
  const failed: SyncBatchFailedItem[] = [];

  for (const rawItem of body.items as SyncQueueItem[]) {
    if (!rawItem || typeof rawItem.idempotencyKey !== 'string') {
      continue;
    }

    if (rawItem.operation === 'PARKING_ENTRY') {
      const payload = rawItem.payload;
      if (!UUID_V4_REGEX.test(payload.id)) {
        failed.push({ idempotencyKey: rawItem.idempotencyKey, error: 'UUID transaksi tidak valid.' });
        continue;
      }

      const existing = await context.env.DB.prepare(
        'SELECT id FROM parking_transactions WHERE id = ? LIMIT 1'
      )
        .bind(payload.id)
        .first<{ id: string }>();

      if (existing) {
        syncedKeys.push(rawItem.idempotencyKey);
        continue;
      }

      const vehicle = await context.env.DB.prepare(
        'SELECT id, name, flat_rate, shortcut_key, is_active FROM vehicle_types WHERE id = ? LIMIT 1'
      )
        .bind(payload.vehicle_type_id)
        .first<VehicleType>();

      if (!vehicle) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Jenis kendaraan tidak ditemukan.',
        });
        continue;
      }

      const shiftCheck = await context.env.DB.prepare(
        'SELECT id FROM shifts WHERE id = ? LIMIT 1'
      )
        .bind(payload.entry_shift_id)
        .first<{ id: number }>();

      const resolvedShiftId = shiftCheck?.id ?? latestShiftRow?.id;
      if (!resolvedShiftId) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Tidak ada shift yang valid untuk mencatat transaksi.',
        });
        continue;
      }

      const plate = payload.plate_number.trim().toUpperCase();
      const entryTime = payload.entry_time || new Date().toISOString();
      const billingMonth = payload.billing_month || entryTime.slice(0, 7);

      await context.env.DB.prepare(
        `INSERT OR IGNORE INTO parking_transactions (
           id, ticket_number, plate_number, vehicle_type_id,
           entry_time, entry_shift_id, status, amount, is_vip, billing_month, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'PARKED', ?, 0, ?, ?)`
      )
        .bind(
          payload.id,
          payload.ticket_number,
          plate,
          vehicle.id,
          entryTime,
          resolvedShiftId,
          vehicle.flat_rate,
          billingMonth,
          entryTime
        )
        .run();

      syncedKeys.push(rawItem.idempotencyKey);
      continue;
    }

    if (rawItem.operation === 'PARKING_EXIT') {
      const payload = rawItem.payload;
      if (!isValidPaymentMethod(payload.payment_method)) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Metode pembayaran tidak valid.',
        });
        continue;
      }

      if (payload.payment_method === 'VIP' && !payload.vip_reason?.trim()) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Alasan Gratis / VIP wajib diisi.',
        });
        continue;
      }

      const tx = await context.env.DB.prepare(
        `SELECT
           pt.id,
           pt.status,
           vt.flat_rate
         FROM parking_transactions pt
         INNER JOIN vehicle_types vt ON vt.id = pt.vehicle_type_id
         WHERE pt.id = ? LIMIT 1`
      )
        .bind(payload.transaction_id)
        .first<Pick<ParkingTransaction, 'id' | 'status' | 'flat_rate'>>();

      if (!tx) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Transaksi parkir belum ditemukan di server.',
        });
        continue;
      }

      if (tx.status === 'COMPLETED') {
        syncedKeys.push(rawItem.idempotencyKey);
        continue;
      }

      const shiftCheck = await context.env.DB.prepare(
        'SELECT id FROM shifts WHERE id = ? LIMIT 1'
      )
        .bind(payload.exit_shift_id)
        .first<{ id: number }>();

      const resolvedExitShiftId = shiftCheck?.id ?? latestShiftRow?.id ?? null;
      const isVip = payload.payment_method === 'VIP' ? 1 : 0;
      const amount = payload.payment_method === 'VIP' ? 0 : tx.flat_rate;
      const vipReason =
        payload.payment_method === 'VIP' ? payload.vip_reason?.trim() ?? null : null;
      const exitTime = payload.exit_time || new Date().toISOString();

      await context.env.DB.prepare(
        `UPDATE parking_transactions
         SET status = 'COMPLETED',
             exit_time = ?,
             exit_shift_id = ?,
             payment_method = ?,
             amount = ?,
             is_vip = ?,
             vip_reason = ?
         WHERE id = ? AND status = 'PARKED'`
      )
        .bind(
          exitTime,
          resolvedExitShiftId,
          payload.payment_method,
          amount,
          isVip,
          vipReason,
          tx.id
        )
        .run();

      syncedKeys.push(rawItem.idempotencyKey);
    }
  }

  let updatedActiveShift: ShiftRecord | null = null;
  if (openShiftRow) {
    updatedActiveShift = await computeLiveShiftTotals(context.env.DB, openShiftRow);
    await context.env.DB.prepare(
      'UPDATE shifts SET expected_cash = ?, expected_qris = ?, vip_count = ? WHERE id = ?'
    )
      .bind(
        updatedActiveShift.expected_cash,
        updatedActiveShift.expected_qris,
        updatedActiveShift.vip_count,
        openShiftRow.id
      )
      .run();
  }

  return jsonResponse({ syncedKeys, failed, activeShift: updatedActiveShift }, 200);
};
