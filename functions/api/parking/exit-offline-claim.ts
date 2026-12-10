import type {
  OfflineClaimPayload,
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

interface ExistingIdRow {
  id: string;
  status: string;
  ticket_number: string;
}

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DISPENSER_TICKET_REGEX = /^[1-9][1-9]\d{4}$/;

function isValidPaymentMethod(method: unknown): method is PaymentMethod {
  return method === 'CASH' || method === 'QRIS' || method === 'VIP';
}

function getUtcDayRange(isoString: string): { dayStart: string; nextDayStart: string } {
  const dayPrefix = isoString.slice(0, 10);
  const startMs = Date.parse(`${dayPrefix}T00:00:00.000Z`);
  const nextDayPrefix = new Date(startMs + 86_400_000).toISOString().slice(0, 10);
  return {
    dayStart: `${dayPrefix}T00:00:00.000Z`,
    nextDayStart: `${nextDayPrefix}T00:00:00.000Z`,
  };
}

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<OfflineClaimPayload>;
  try {
    body = (await context.request.json()) as Partial<OfflineClaimPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const claimId = typeof body.id === 'string' ? body.id.trim() : '';
  const ticketNumber = typeof body.ticket_number === 'string' ? body.ticket_number.trim() : '';
  const vehicleTypeId =
    typeof body.vehicle_type_id === 'number' &&
    Number.isInteger(body.vehicle_type_id) &&
    body.vehicle_type_id > 0
      ? body.vehicle_type_id
      : null;
  const paymentMethod = body.payment_method;
  const vipReason = typeof body.vip_reason === 'string' ? body.vip_reason.trim() : '';

  if (!UUID_V4_REGEX.test(claimId)) {
    return errorResponse('ID transaksi klaim harus berupa UUID v4 yang valid.', 400);
  }
  if (!DISPENSER_TICKET_REGEX.test(ticketNumber)) {
    return errorResponse(
      'Nomor karcis harus 6 digit format dispenser (prefix 11–99 tanpa angka 0).',
      400
    );
  }
  if (vehicleTypeId === null) {
    return errorResponse('Jenis kendaraan wajib dipilih dan valid.', 400);
  }
  if (!isValidPaymentMethod(paymentMethod)) {
    return errorResponse('Metode pembayaran harus CASH, QRIS, atau VIP.', 400);
  }
  if (paymentMethod === 'VIP' && !vipReason) {
    return errorResponse('Alasan Gratis / VIP wajib dipilih atau diisi.', 400);
  }

  let entryTimeEstimate: string | null = null;
  if (body.entry_time_estimate !== undefined && body.entry_time_estimate !== null) {
    if (typeof body.entry_time_estimate !== 'string') {
      return errorResponse('Format perkiraan waktu masuk tidak valid.', 400);
    }
    const trimmedEstimate = body.entry_time_estimate.trim();
    if (trimmedEstimate.length > 0) {
      const parsedMs = Date.parse(trimmedEstimate);
      if (Number.isNaN(parsedMs)) {
        return errorResponse('Format perkiraan waktu masuk tidak valid.', 400);
      }
      entryTimeEstimate = new Date(parsedMs).toISOString();
    }
  }

  const nowIso = new Date().toISOString();
  const targetEntryTime = entryTimeEstimate ?? nowIso;
  const { dayStart, nextDayStart } = getUtcDayRange(targetEntryTime);

  const [shiftResult, vehicleResult, ticketResult, existingIdResult] = await context.env.DB.batch([
    context.env.DB.prepare(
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
    ).bind(auth.user.id),
    context.env.DB.prepare(
      'SELECT id, name, flat_rate, shortcut_key FROM vehicle_types WHERE id = ? LIMIT 1'
    ).bind(vehicleTypeId),
    context.env.DB.prepare(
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
       WHERE pt.ticket_number = ?
         AND pt.entry_time >= ?
         AND pt.entry_time < ?
       ORDER BY
         CASE pt.status
           WHEN 'COMPLETED' THEN 0
           WHEN 'PARKED' THEN 1
           ELSE 2
         END,
         pt.created_at DESC
       LIMIT 1`
    ).bind(ticketNumber, dayStart, nextDayStart),
    context.env.DB.prepare(
      'SELECT id, status, ticket_number FROM parking_transactions WHERE id = ? LIMIT 1'
    ).bind(claimId),
  ]);

  const openShiftRow =
    (shiftResult?.results?.[0] as ShiftRecord | undefined) ?? null;
  if (!openShiftRow) {
    return errorResponse(
      'Belum ada shift aktif. Buka shift terlebih dahulu di menu Manajemen Shift.',
      400
    );
  }

  const targetVehicle =
    (vehicleResult?.results?.[0] as VehicleTypeRow | undefined) ?? null;
  if (!targetVehicle) {
    return errorResponse('Jenis kendaraan tidak ditemukan.', 400);
  }

  const existingByTicket =
    (ticketResult?.results?.[0] as ParkingTransaction | undefined) ?? null;
  const existingById =
    (existingIdResult?.results?.[0] as ExistingIdRow | undefined) ?? null;

  if (existingByTicket?.status === 'COMPLETED' || existingById?.status === 'COMPLETED') {
    return errorResponse('Nomor karcis ini sudah diproses keluar hari ini.', 409);
  }

  const isVip = paymentMethod === 'VIP' ? 1 : 0;
  const finalAmount = paymentMethod === 'VIP' ? 0 : targetVehicle.flat_rate;
  const finalVipReason = paymentMethod === 'VIP' ? vipReason : null;
  const billingMonth = nowIso.slice(0, 7);

  let transaction: ParkingTransaction;

  if (existingByTicket && existingByTicket.status === 'PARKED') {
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
        targetVehicle.id,
        nowIso,
        openShiftRow.id,
        paymentMethod,
        finalAmount,
        isVip,
        finalVipReason,
        existingByTicket.id
      )
      .run();

    if ((updateResult.meta?.changes ?? 0) === 0) {
      return errorResponse('Nomor karcis ini sudah diproses keluar hari ini.', 409);
    }

    transaction = {
      ...existingByTicket,
      vehicle_type_id: targetVehicle.id,
      vehicle_name: targetVehicle.name,
      flat_rate: targetVehicle.flat_rate,
      shortcut_key: targetVehicle.shortcut_key,
      exit_time: nowIso,
      exit_shift_id: openShiftRow.id,
      status: 'COMPLETED',
      payment_method: paymentMethod,
      amount: finalAmount,
      is_vip: isVip,
      vip_reason: finalVipReason,
    };
  } else {
    if (existingById) {
      return errorResponse('ID transaksi klaim sudah digunakan sebelumnya.', 409);
    }

    await context.env.DB.prepare(
      `INSERT INTO parking_transactions (
         id, ticket_number, plate_number, vehicle_type_id, entry_source,
         entry_time, exit_time, entry_shift_id, exit_shift_id,
         status, payment_method, amount, is_vip, vip_reason, billing_month, created_at
       ) VALUES (?, ?, NULL, ?, 'DISPENSER', ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        claimId,
        ticketNumber,
        targetVehicle.id,
        targetEntryTime,
        nowIso,
        openShiftRow.id,
        openShiftRow.id,
        paymentMethod,
        finalAmount,
        isVip,
        finalVipReason,
        billingMonth,
        nowIso
      )
      .run();

    transaction = {
      id: claimId,
      ticket_number: ticketNumber,
      plate_number: null,
      vehicle_type_id: targetVehicle.id,
      vehicle_name: targetVehicle.name,
      flat_rate: targetVehicle.flat_rate,
      shortcut_key: targetVehicle.shortcut_key,
      entry_source: 'DISPENSER',
      entry_time: targetEntryTime,
      exit_time: nowIso,
      entry_shift_id: openShiftRow.id,
      exit_shift_id: openShiftRow.id,
      status: 'COMPLETED',
      payment_method: paymentMethod,
      amount: finalAmount,
      is_vip: isVip,
      vip_reason: finalVipReason,
      billing_month: billingMonth,
      created_at: nowIso,
    };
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

  if (paymentMethod === 'VIP') {
    const isSupervisorOrAdmin =
      auth.user.role === 'PENGAWAS' || auth.user.role === 'ADMIN';
    const reviewStatus = isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW';
    const shiftIdForAudit = typeof openShiftRow.id === 'number' ? openShiftRow.id : null;

    batchFollowUps.push(
      context.env.DB.prepare(
        `INSERT OR IGNORE INTO exception_audit_logs (
           id, transaction_id, ticket_number, plate_number, vehicle_type_name,
           normal_rate, action_type, reason_category, reason_notes, shift_id,
           actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
           reviewed_at, review_notes, billing_month, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'VIP', ?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        transaction.id,
        transaction.ticket_number,
        transaction.plate_number ?? '-',
        targetVehicle.name,
        targetVehicle.flat_rate,
        vipReason,
        shiftIdForAudit,
        auth.user.id,
        auth.user.full_name,
        reviewStatus,
        isSupervisorOrAdmin ? auth.user.id : null,
        isSupervisorOrAdmin ? auth.user.full_name : null,
        isSupervisorOrAdmin ? nowIso : null,
        transaction.billing_month,
        nowIso
      )
    );
  }

  if (batchFollowUps.length > 0) {
    await context.env.DB.batch(batchFollowUps);
  }

  return jsonResponse({ transaction, activeShift: updatedShift }, 200);
};
