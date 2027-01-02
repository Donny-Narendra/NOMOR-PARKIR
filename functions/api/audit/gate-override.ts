import type {
  ExceptionAuditLogItem,
  GateChannel,
  GateOverridePayload,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isGateChannel(val: unknown): val is GateChannel {
  return val === 'CH1' || val === 'CH2';
}

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<GateOverridePayload>;
  try {
    body = (await context.request.json()) as Partial<GateOverridePayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  if (!isGateChannel(body.gate_channel)) {
    return errorResponse('gate_channel harus CH1 atau CH2.', 400);
  }
  const gateChannel: GateChannel = body.gate_channel;

  const reasonCategory =
    typeof body.reason_category === 'string' ? body.reason_category.trim() : '';
  if (reasonCategory.length < 2 || reasonCategory.length > 80) {
    return errorResponse('Kategori alasan wajib diisi (2–80 karakter).', 400);
  }

  let reasonNotes = '';
  if (body.reason_notes !== undefined && body.reason_notes !== null) {
    if (typeof body.reason_notes !== 'string') {
      return errorResponse('Catatan alasan harus berupa teks.', 400);
    }
    reasonNotes = body.reason_notes.trim();
    if (reasonNotes.length > 240) {
      return errorResponse('Catatan alasan maksimal 240 karakter.', 400);
    }
  }

  if (reasonCategory === 'Lainnya' && reasonNotes.length < 3) {
    return errorResponse(
      'Catatan alasan "Lainnya" wajib diisi minimal 3 karakter.',
      400
    );
  }

  let auditId: string;
  if (body.id !== undefined && body.id !== null) {
    if (typeof body.id !== 'string' || !UUID_V4_REGEX.test(body.id.trim())) {
      return errorResponse('ID audit harus berupa UUID v4 yang valid.', 400);
    }
    auditId = body.id.trim();
  } else {
    auditId = crypto.randomUUID();
  }

  let resolvedShiftId: number | null = null;
  if (
    typeof body.shift_id === 'number' &&
    Number.isInteger(body.shift_id) &&
    body.shift_id > 0
  ) {
    resolvedShiftId = body.shift_id;
  } else {
    const openShift = await context.env.DB.prepare(
      "SELECT id FROM shifts WHERE user_id = ? AND status = 'OPEN' ORDER BY id DESC LIMIT 1"
    )
      .bind(auth.user.id)
      .first<{ id: number }>();
    resolvedShiftId = openShift?.id ?? null;
  }

  const nowIso = new Date().toISOString();
  const billingMonth = nowIso.slice(0, 7);
  const transactionId = `GATE-${auditId}`;
  const ticketNumber = gateChannel === 'CH1' ? 'PORTAL-CH1' : 'PORTAL-CH2';
  const vehicleTypeName =
    gateChannel === 'CH1' ? 'Portal Masuk (CH1)' : 'Portal Keluar (CH2)';

  const insertResult = await context.env.DB.prepare(
    `INSERT OR IGNORE INTO exception_audit_logs (
       id, transaction_id, ticket_number, plate_number, vehicle_type_name,
       normal_rate, action_type, reason_category, reason_notes, shift_id,
       actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
       reviewed_at, review_notes, billing_month, created_at
     ) VALUES (?, ?, ?, 'MANUAL OVERRIDE', ?, 0, 'GATE_OVERRIDE', ?, ?, ?, ?, ?, 'PENDING_REVIEW', NULL, NULL, NULL, NULL, ?, ?)`
  )
    .bind(
      auditId,
      transactionId,
      ticketNumber,
      vehicleTypeName,
      reasonCategory,
      reasonNotes || null,
      resolvedShiftId,
      auth.user.id,
      auth.user.full_name,
      billingMonth,
      nowIso
    )
    .run();

  if ((insertResult.meta?.changes ?? 0) === 0) {
    const existingLog = await context.env.DB.prepare(
      `SELECT
         id, transaction_id, ticket_number, plate_number, vehicle_type_name,
         normal_rate, action_type, reason_category, reason_notes, shift_id,
         actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
         reviewed_at, review_notes, billing_month, created_at
       FROM exception_audit_logs
       WHERE id = ? LIMIT 1`
    )
      .bind(auditId)
      .first<ExceptionAuditLogItem>();

    if (existingLog) {
      return jsonResponse({ audit_log: existingLog }, 201);
    }
  }

  const auditLog: ExceptionAuditLogItem = {
    id: auditId,
    transaction_id: transactionId,
    ticket_number: ticketNumber,
    plate_number: 'MANUAL OVERRIDE',
    vehicle_type_name: vehicleTypeName,
    normal_rate: 0,
    action_type: 'GATE_OVERRIDE',
    reason_category: reasonCategory,
    reason_notes: reasonNotes || null,
    shift_id: resolvedShiftId,
    actor_user_id: auth.user.id,
    actor_name: auth.user.full_name,
    review_status: 'PENDING_REVIEW',
    reviewed_by: null,
    reviewed_by_name: null,
    reviewed_at: null,
    review_notes: null,
    billing_month: billingMonth,
    created_at: nowIso,
  };

  return jsonResponse({ audit_log: auditLog }, 201);
};
