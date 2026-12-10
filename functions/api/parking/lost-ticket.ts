import type {
  ExceptionAuditLogItem,
  LostTicketPayload,
  LostTicketResponse,
  ParkingTransaction,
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

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEVICE_PREFIX_REGEX = /^[1-9][1-9]$/;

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

  let body: Partial<LostTicketPayload>;
  try {
    body = (await context.request.json()) as Partial<LostTicketPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const claimId = typeof body.id === 'string' ? body.id.trim() : '';
  const cleanPlate =
    typeof body.plate_number === 'string' ? body.plate_number.trim().toUpperCase() : '';
  const cleanOwnerNote =
    typeof body.owner_note === 'string' ? body.owner_note.trim() : '';
  const vehicleTypeId =
    typeof body.vehicle_type_id === 'number' &&
    Number.isInteger(body.vehicle_type_id) &&
    body.vehicle_type_id > 0
      ? body.vehicle_type_id
      : null;
  const paymentMethod = body.payment_method;
  const applyFine = body.apply_fine;

  if (!UUID_V4_REGEX.test(claimId)) {
    return errorResponse('ID transaksi karcis hilang harus berupa UUID v4 yang valid.', 400);
  }
  if (cleanPlate.length < 3 || cleanPlate.length > 20) {
    return errorResponse(
      'Nomor plat hasil verifikasi STNK wajib diisi (3–20 karakter).',
      400
    );
  }
  if (cleanOwnerNote.length < 3) {
    return errorResponse(
      'Catatan identitas pemilik (KTP/SIM/No. HP) wajib diisi minimal 3 karakter.',
      400
    );
  }
  if (vehicleTypeId === null) {
    return errorResponse('Jenis kendaraan wajib dipilih dan valid.', 400);
  }
  if (paymentMethod !== 'CASH' && paymentMethod !== 'QRIS') {
    return errorResponse(
      'Metode pembayaran karcis hilang hanya mendukung CASH atau QRIS.',
      400
    );
  }
  if (typeof applyFine !== 'boolean') {
    return errorResponse('Status pengenaan denda (apply_fine) wajib bernilai boolean.', 400);
  }

  let devicePrefix = '99';
  if (body.device_prefix !== undefined && body.device_prefix !== null) {
    if (typeof body.device_prefix !== 'string') {
      return errorResponse('Kode prefix perangkat harus berupa teks 2 angka.', 400);
    }
    const trimmedPrefix = body.device_prefix.trim();
    if (trimmedPrefix.length > 0) {
      if (!DEVICE_PREFIX_REGEX.test(trimmedPrefix)) {
        return errorResponse(
          'Kode prefix perangkat harus 2 angka (11–99, tanpa angka 0).',
          400
        );
      }
      devicePrefix = trimmedPrefix;
    }
  }

  const nowIso = new Date().toISOString();
  const billingMonth = nowIso.slice(0, 7);
  const { dayStart, nextDayStart } = getUtcDayRange(nowIso);

  const [
    shiftResult,
    vehicleResult,
    fineResult,
    matchedDispenserResult,
    maxSeqResult,
    existingIdResult,
  ] = await context.env.DB.batch([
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
      "SELECT value FROM app_settings WHERE key = 'lost_ticket_fine' LIMIT 1"
    ),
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
       WHERE pt.entry_source = 'DISPENSER'
         AND pt.status = 'PARKED'
         AND pt.entry_time >= ?
         AND pt.entry_time < ?
       ORDER BY pt.entry_time ASC
       LIMIT 1`
    ).bind(dayStart, nextDayStart),
    context.env.DB.prepare(
      `SELECT MAX(CAST(SUBSTR(ticket_number, 3) AS INTEGER)) AS max_seq
       FROM parking_transactions
       WHERE entry_time >= ? AND entry_time < ?
         AND length(ticket_number) = 6
         AND ticket_number LIKE ?`
    ).bind(dayStart, nextDayStart, `${devicePrefix}%`),
    context.env.DB.prepare(
      'SELECT id FROM parking_transactions WHERE id = ? LIMIT 1'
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

  const vehicle =
    (vehicleResult?.results?.[0] as VehicleTypeRow | undefined) ?? null;
  if (!vehicle) {
    return errorResponse('Jenis kendaraan tidak ditemukan.', 400);
  }

  const fineRow = (fineResult?.results?.[0] as { value: string } | undefined) ?? null;
  const parsedFine = Number.parseInt(fineRow?.value ?? '0', 10);
  const lostTicketFine = Number.isFinite(parsedFine) && parsedFine >= 0 ? parsedFine : 0;

  const matchedTx =
    (matchedDispenserResult?.results?.[0] as ParkingTransaction | undefined) ?? null;
  const maxSeqRow =
    (maxSeqResult?.results?.[0] as { max_seq: number | null } | undefined) ?? null;
  const existingById =
    (existingIdResult?.results?.[0] as { id: string } | undefined) ?? null;

  if (!matchedTx && existingById) {
    return errorResponse('ID transaksi karcis hilang sudah digunakan sebelumnya.', 409);
  }

  const baseRate = vehicle.flat_rate;
  const fineAmount = applyFine ? lostTicketFine : 0;
  const totalAmount = baseRate + fineAmount;

  const isSupervisorOrAdmin =
    auth.user.role === 'PENGAWAS' || auth.user.role === 'ADMIN';
  const reviewStatus = isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW';
  const reviewedBy = isSupervisorOrAdmin ? auth.user.id : null;
  const reviewedByName = isSupervisorOrAdmin ? auth.user.full_name : null;
  const reviewedAt = isSupervisorOrAdmin ? nowIso : null;
  const shiftIdForAudit = typeof openShiftRow.id === 'number' ? openShiftRow.id : null;

  const ownerNoteWithFineInfo = applyFine
    ? `${cleanOwnerNote} | Tarif Rp ${baseRate} + Denda Rp ${fineAmount}`
    : `${cleanOwnerNote} | Tanpa Denda (Tarif Rp ${baseRate})`;

  const auditId = crypto.randomUUID();
  const reasonCategory = 'Karcis Hilang (Verifikasi STNK)';

  let txId: string;
  let ticketNumber: string;
  let entryTime: string;
  let entryShiftId: number | string;
  let txBillingMonth: string;
  let createdAt: string;
  let txStmt: D1PreparedStatement;
  let auditStmt: D1PreparedStatement;

  if (matchedTx) {
    txId = matchedTx.id;
    ticketNumber = matchedTx.ticket_number;
    entryTime = matchedTx.entry_time;
    entryShiftId = matchedTx.entry_shift_id;
    txBillingMonth = matchedTx.billing_month;
    createdAt = matchedTx.created_at;

    txStmt = context.env.DB.prepare(
      `UPDATE parking_transactions
       SET plate_number = ?,
           vehicle_type_id = ?,
           status = 'COMPLETED',
           payment_method = ?,
           amount = ?,
           exit_time = ?,
           exit_shift_id = ?,
           is_vip = 0,
           vip_reason = NULL
       WHERE id = ? AND status = 'PARKED'`
    ).bind(
      cleanPlate,
      vehicle.id,
      paymentMethod,
      totalAmount,
      nowIso,
      openShiftRow.id,
      txId
    );

    auditStmt = context.env.DB.prepare(
      `INSERT OR IGNORE INTO exception_audit_logs (
         id, transaction_id, ticket_number, plate_number, vehicle_type_name,
         normal_rate, action_type, reason_category, reason_notes, shift_id,
         actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
         reviewed_at, review_notes, billing_month, created_at
       )
       SELECT ?, ?, ?, ?, ?, ?, 'LOST_TICKET', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM parking_transactions
         WHERE id = ? AND status = 'COMPLETED' AND exit_time = ? AND plate_number = ?
       )`
    ).bind(
      auditId,
      txId,
      ticketNumber,
      cleanPlate,
      vehicle.name,
      totalAmount,
      reasonCategory,
      ownerNoteWithFineInfo,
      shiftIdForAudit,
      auth.user.id,
      auth.user.full_name,
      reviewStatus,
      reviewedBy,
      reviewedByName,
      reviewedAt,
      txBillingMonth,
      nowIso,
      txId,
      nowIso,
      cleanPlate
    );
  } else {
    const rawMaxSeq = maxSeqRow?.max_seq ?? 0;
    const nextSeq =
      rawMaxSeq < 9999 ? rawMaxSeq + 1 : Math.floor(1000 + Math.random() * 9000);
    ticketNumber = `${devicePrefix}${String(nextSeq).padStart(4, '0')}`;
    txId = claimId;
    entryTime = nowIso;
    entryShiftId = openShiftRow.id;
    txBillingMonth = billingMonth;
    createdAt = nowIso;

    txStmt = context.env.DB.prepare(
      `INSERT INTO parking_transactions (
         id, ticket_number, plate_number, vehicle_type_id, entry_source,
         entry_time, exit_time, entry_shift_id, exit_shift_id,
         status, payment_method, amount, is_vip, vip_reason, billing_month, created_at
       ) VALUES (?, ?, ?, ?, 'DISPENSER', ?, ?, ?, ?, 'COMPLETED', ?, ?, 0, NULL, ?, ?)`
    ).bind(
      txId,
      ticketNumber,
      cleanPlate,
      vehicle.id,
      entryTime,
      nowIso,
      entryShiftId,
      openShiftRow.id,
      paymentMethod,
      totalAmount,
      txBillingMonth,
      createdAt
    );

    auditStmt = context.env.DB.prepare(
      `INSERT OR IGNORE INTO exception_audit_logs (
         id, transaction_id, ticket_number, plate_number, vehicle_type_name,
         normal_rate, action_type, reason_category, reason_notes, shift_id,
         actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
         reviewed_at, review_notes, billing_month, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'LOST_TICKET', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
    ).bind(
      auditId,
      txId,
      ticketNumber,
      cleanPlate,
      vehicle.name,
      totalAmount,
      reasonCategory,
      ownerNoteWithFineInfo,
      shiftIdForAudit,
      auth.user.id,
      auth.user.full_name,
      reviewStatus,
      reviewedBy,
      reviewedByName,
      reviewedAt,
      txBillingMonth,
      nowIso
    );
  }

  const writeResults = await context.env.DB.batch([txStmt, auditStmt]);
  if (matchedTx && (writeResults[0]?.meta?.changes ?? 0) === 0) {
    return errorResponse(
      'Karcis dispenser yang dicocokkan sudah diproses transaksi lain. Silakan ulangi.',
      409
    );
  }

  const updatedShift = await computeLiveShiftTotals(context.env.DB, openShiftRow);
  const shiftTotalsChanged =
    updatedShift.expected_cash !== openShiftRow.expected_cash ||
    updatedShift.expected_qris !== openShiftRow.expected_qris ||
    updatedShift.vip_count !== openShiftRow.vip_count;

  if (shiftTotalsChanged) {
    await context.env.DB.prepare(
      `UPDATE shifts
       SET expected_cash = ?, expected_qris = ?, vip_count = ?
       WHERE id = ?
         AND (expected_cash != ? OR expected_qris != ? OR vip_count != ?)`
    )
      .bind(
        updatedShift.expected_cash,
        updatedShift.expected_qris,
        updatedShift.vip_count,
        openShiftRow.id,
        updatedShift.expected_cash,
        updatedShift.expected_qris,
        updatedShift.vip_count
      )
      .run();
  }

  const transaction: ParkingTransaction = {
    id: txId,
    ticket_number: ticketNumber,
    plate_number: cleanPlate,
    vehicle_type_id: vehicle.id,
    vehicle_name: vehicle.name,
    flat_rate: vehicle.flat_rate,
    shortcut_key: vehicle.shortcut_key,
    entry_source: matchedTx ? (matchedTx.entry_source ?? 'DISPENSER') : 'DISPENSER',
    entry_time: entryTime,
    exit_time: nowIso,
    entry_shift_id: entryShiftId,
    exit_shift_id: openShiftRow.id,
    status: 'COMPLETED',
    payment_method: paymentMethod,
    amount: totalAmount,
    is_vip: 0,
    vip_reason: null,
    billing_month: txBillingMonth,
    created_at: createdAt,
  };

  const auditLog: ExceptionAuditLogItem = {
    id: auditId,
    transaction_id: txId,
    ticket_number: ticketNumber,
    plate_number: cleanPlate,
    vehicle_type_name: vehicle.name,
    normal_rate: totalAmount,
    action_type: 'LOST_TICKET',
    reason_category: reasonCategory,
    reason_notes: ownerNoteWithFineInfo,
    shift_id: shiftIdForAudit,
    actor_user_id: auth.user.id,
    actor_name: auth.user.full_name,
    review_status: reviewStatus,
    reviewed_by: reviewedBy,
    reviewed_by_name: reviewedByName,
    reviewed_at: reviewedAt,
    review_notes: null,
    billing_month: txBillingMonth,
    created_at: nowIso,
  };

  const responsePayload: LostTicketResponse = {
    transaction,
    audit_log: auditLog,
    activeShift: updatedShift,
    base_rate: baseRate,
    fine_amount: fineAmount,
    matched_dispenser_ticket: matchedTx !== null,
  };

  return jsonResponse<LostTicketResponse>(responsePayload, 200);
};
