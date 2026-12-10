import type {
  ParkingExitPayload,
  ParkingTransaction,
  PaymentMethod,
  ShiftRecord,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';
import { computeLiveShiftTotals } from '../shifts/index';

interface VehicleTypeRow {
  id: number;
  name: string;
  flat_rate: number;
  shortcut_key: string;
}

function isValidPaymentMethod(method: unknown): method is PaymentMethod {
  return method === 'CASH' || method === 'QRIS' || method === 'VIP';
}

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<ParkingExitPayload>;
  try {
    body = (await context.request.json()) as Partial<ParkingExitPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const transactionId =
    typeof body.transaction_id === 'string' ? body.transaction_id.trim() : '';
  const paymentMethod = body.payment_method;
  const vipReason = typeof body.vip_reason === 'string' ? body.vip_reason.trim() : '';
  const requestedVehicleTypeId =
    typeof body.vehicle_type_id === 'number' &&
    Number.isInteger(body.vehicle_type_id) &&
    body.vehicle_type_id > 0
      ? body.vehicle_type_id
      : null;
  const downgradeReason =
    typeof body.downgrade_reason === 'string' ? body.downgrade_reason.trim() : '';

  if (!transactionId) {
    return errorResponse('ID transaksi wajib diisi.', 400);
  }
  if (
    body.vehicle_type_id !== undefined &&
    body.vehicle_type_id !== null &&
    requestedVehicleTypeId === null
  ) {
    return errorResponse('Jenis kendaraan tidak valid.', 400);
  }
  if (!isValidPaymentMethod(paymentMethod)) {
    return errorResponse('Metode pembayaran harus CASH, QRIS, atau VIP.', 400);
  }
  if (paymentMethod === 'VIP' && !vipReason) {
    return errorResponse('Alasan Gratis / VIP wajib dipilih atau diisi.', 400);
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

  if (!openShiftRow) {
    return errorResponse(
      'Belum ada shift aktif. Buka shift terlebih dahulu di menu Manajemen Shift.',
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
       COALESCE(vt.flat_rate, pt.amount, 0) AS flat_rate,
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

  if (existing.status === 'COMPLETED') {
    return errorResponse('Transaksi ini sudah diproses keluar sebelumnya', 409);
  }

  if (existing.status !== 'PARKED') {
    return errorResponse('Transaksi ini sudah diselesaikan atau dibatalkan.', 409);
  }

  let finalVehicleTypeId: number;
  let finalVehicleName: string;
  let finalFlatRate: number;
  let finalShortcutKey: string | null = existing.shortcut_key;
  let isDowngrade = false;
  let oldVehicleName = existing.vehicle_name ?? '-';
  let rateDiff = 0;

  if (existing.vehicle_type_id === null) {
    if (requestedVehicleTypeId === null) {
      return errorResponse(
        'Jenis kendaraan wajib dipilih untuk karcis dispenser umum.',
        400
      );
    }

    const targetVehicle = await context.env.DB.prepare(
      'SELECT id, name, flat_rate, shortcut_key FROM vehicle_types WHERE id = ? LIMIT 1'
    )
      .bind(requestedVehicleTypeId)
      .first<VehicleTypeRow>();

    if (!targetVehicle) {
      return errorResponse('Jenis kendaraan tidak ditemukan.', 400);
    }

    finalVehicleTypeId = targetVehicle.id;
    finalVehicleName = targetVehicle.name;
    finalFlatRate = targetVehicle.flat_rate;
    finalShortcutKey = targetVehicle.shortcut_key;
  } else {
    finalVehicleTypeId = existing.vehicle_type_id;
    finalVehicleName = existing.vehicle_name ?? 'Lainnya';
    finalFlatRate = existing.flat_rate;

    if (
      requestedVehicleTypeId !== null &&
      requestedVehicleTypeId !== existing.vehicle_type_id
    ) {
      const targetVehicle = await context.env.DB.prepare(
        'SELECT id, name, flat_rate, shortcut_key FROM vehicle_types WHERE id = ? LIMIT 1'
      )
        .bind(requestedVehicleTypeId)
        .first<VehicleTypeRow>();

      if (!targetVehicle) {
        return errorResponse('Jenis kendaraan tidak ditemukan.', 400);
      }

      if (targetVehicle.flat_rate < existing.flat_rate) {
        if (downgradeReason.length < 3) {
          return errorResponse(
            'Alasan penurunan kategori kendaraan wajib diisi.',
            400
          );
        }
        isDowngrade = true;
        oldVehicleName = existing.vehicle_name ?? '-';
        rateDiff = existing.flat_rate - targetVehicle.flat_rate;
      }

      finalVehicleTypeId = targetVehicle.id;
      finalVehicleName = targetVehicle.name;
      finalFlatRate = targetVehicle.flat_rate;
      finalShortcutKey = targetVehicle.shortcut_key;
    }
  }

  const exitTime = new Date().toISOString();
  const isVip = paymentMethod === 'VIP' ? 1 : 0;
  const finalAmount = paymentMethod === 'VIP' ? 0 : finalFlatRate;
  const finalVipReason = paymentMethod === 'VIP' ? vipReason : null;

  const updateResult = await context.env.DB.prepare(
    `UPDATE parking_transactions
     SET vehicle_type_id = ?,
         status = 'COMPLETED',
         exit_time = ?,
         exit_shift_id = ?,
         payment_method = ?,
         amount = ?,
         is_vip = ?,
         vip_reason = ?
     WHERE id = ? AND status = 'PARKED'`
  )
    .bind(
      finalVehicleTypeId,
      exitTime,
      openShiftRow.id,
      paymentMethod,
      finalAmount,
      isVip,
      finalVipReason,
      transactionId
    )
    .run();

  const changes = updateResult.meta?.changes ?? 0;
  if (changes === 0) {
    const latest = await context.env.DB.prepare(
      'SELECT status FROM parking_transactions WHERE id = ? LIMIT 1'
    )
      .bind(transactionId)
      .first<{ status: string }>();

    if (latest?.status === 'COMPLETED') {
      return errorResponse('Transaksi ini sudah diproses keluar sebelumnya', 409);
    }

    return errorResponse('Transaksi ini sudah diselesaikan atau dibatalkan.', 409);
  }

  const updatedShift = await computeLiveShiftTotals(context.env.DB, openShiftRow);
  const batchFollowUps: D1PreparedStatement[] = [];
  const shiftTotalsChanged =
    updatedShift.expected_cash !== openShiftRow.expected_cash ||
    updatedShift.expected_qris !== openShiftRow.expected_qris ||
    updatedShift.vip_count !== openShiftRow.vip_count;

  if (shiftTotalsChanged) {
    batchFollowUps.push(
      context.env.DB.prepare(
        `UPDATE shifts
         SET expected_cash = ?, expected_qris = ?, vip_count = ?
         WHERE id = ?
           AND (expected_cash != ? OR expected_qris != ? OR vip_count != ?)`
      ).bind(
        updatedShift.expected_cash,
        updatedShift.expected_qris,
        updatedShift.vip_count,
        openShiftRow.id,
        updatedShift.expected_cash,
        updatedShift.expected_qris,
        updatedShift.vip_count
      )
    );
  }

  const isSupervisorOrAdmin =
    auth.user.role === 'PENGAWAS' || auth.user.role === 'ADMIN';
  const reviewStatus = isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW';
  const shiftIdForAudit = typeof openShiftRow.id === 'number' ? openShiftRow.id : null;

  if (paymentMethod === 'VIP') {
    const vipReasonNotes = isDowngrade
      ? `Downgrade ${oldVehicleName} -> ${finalVehicleName} (selisih Rp ${rateDiff}): ${downgradeReason}`
      : null;
    batchFollowUps.push(
      context.env.DB.prepare(
        `INSERT OR IGNORE INTO exception_audit_logs (
           id, transaction_id, ticket_number, plate_number, vehicle_type_name,
           normal_rate, action_type, reason_category, reason_notes, shift_id,
           actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
           reviewed_at, review_notes, billing_month, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'VIP', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        existing.id,
        existing.ticket_number,
        existing.plate_number ?? '-',
        finalVehicleName,
        finalFlatRate,
        vipReason,
        vipReasonNotes,
        shiftIdForAudit,
        auth.user.id,
        auth.user.full_name,
        reviewStatus,
        isSupervisorOrAdmin ? auth.user.id : null,
        isSupervisorOrAdmin ? auth.user.full_name : null,
        isSupervisorOrAdmin ? exitTime : null,
        existing.billing_month,
        exitTime
      )
    );
  } else if (isDowngrade) {
    batchFollowUps.push(
      context.env.DB.prepare(
        `INSERT OR IGNORE INTO exception_audit_logs (
           id, transaction_id, ticket_number, plate_number, vehicle_type_name,
           normal_rate, action_type, reason_category, reason_notes, shift_id,
           actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
           reviewed_at, review_notes, billing_month, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'DOWNGRADE', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        existing.id,
        existing.ticket_number,
        existing.plate_number ?? '-',
        `${oldVehicleName} -> ${finalVehicleName}`,
        rateDiff,
        'Penurunan Kategori Kendaraan',
        downgradeReason,
        shiftIdForAudit,
        auth.user.id,
        auth.user.full_name,
        reviewStatus,
        isSupervisorOrAdmin ? auth.user.id : null,
        isSupervisorOrAdmin ? auth.user.full_name : null,
        isSupervisorOrAdmin ? exitTime : null,
        existing.billing_month,
        exitTime
      )
    );
  }

  if (batchFollowUps.length > 0) {
    await context.env.DB.batch(batchFollowUps);
  }

  const transaction: ParkingTransaction = {
    ...existing,
    vehicle_type_id: finalVehicleTypeId,
    vehicle_name: finalVehicleName,
    flat_rate: finalFlatRate,
    shortcut_key: finalShortcutKey,
    exit_time: exitTime,
    exit_shift_id: openShiftRow.id,
    status: 'COMPLETED',
    payment_method: paymentMethod,
    amount: finalAmount,
    is_vip: isVip,
    vip_reason: finalVipReason,
  };

  return jsonResponse({ transaction, activeShift: updatedShift }, 200);
};
