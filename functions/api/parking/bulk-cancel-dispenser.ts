import type {
  BulkCancelDispenserPayload,
  BulkCancelDispenserResponse,
  EntrySource,
  ParkingStatus,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

interface PreloadedDispenserRow {
  id: string;
  ticket_number: string;
  plate_number: string | null;
  entry_source: EntrySource | null;
  status: ParkingStatus;
  entry_shift_id: number;
  billing_month: string;
  vehicle_name: string | null;
  flat_rate: number;
}

const MAX_BULK_IDS = 50;
// Keep chunks even so each (UPDATE, INSERT) pair stays together and <= 35 statements per D1 batch
const D1_MAX_PAIR_STATEMENTS = 34;

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<BulkCancelDispenserPayload>;
  try {
    body = (await context.request.json()) as Partial<BulkCancelDispenserPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  if (!Array.isArray(body.transaction_ids)) {
    return errorResponse('transaction_ids wajib berupa array ID transaksi.', 400);
  }

  const uniqueIdSet = new Set<string>();
  for (const rawId of body.transaction_ids) {
    if (typeof rawId !== 'string') {
      return errorResponse('Setiap elemen transaction_ids harus berupa string ID.', 400);
    }
    const trimmed = rawId.trim();
    if (trimmed.length > 0) {
      uniqueIdSet.add(trimmed);
    }
  }

  const uniqueIds = Array.from(uniqueIdSet);
  if (uniqueIds.length === 0) {
    return errorResponse('Minimal 1 ID transaksi wajib dipilih.', 400);
  }
  if (uniqueIds.length > MAX_BULK_IDS) {
    return errorResponse(
      `Maksimal ${MAX_BULK_IDS} transaksi dispenser dapat dibatalkan dalam satu permintaan.`,
      400
    );
  }

  const cleanReason =
    typeof body.reason_notes === 'string' ? body.reason_notes.trim() : '';
  if (cleanReason.length < 3) {
    return errorResponse('Catatan alasan pembatalan massal wajib diisi minimal 3 karakter.', 400);
  }

  const placeholders = uniqueIds.map(() => '?').join(', ');
  const preloadResult = await context.env.DB.prepare(
    `SELECT
       pt.id,
       pt.ticket_number,
       pt.plate_number,
       pt.entry_source,
       pt.status,
       pt.entry_shift_id,
       pt.billing_month,
       vt.name AS vehicle_name,
       COALESCE(vt.flat_rate, 0) AS flat_rate
     FROM parking_transactions pt
     LEFT JOIN vehicle_types vt ON vt.id = pt.vehicle_type_id
     WHERE pt.id IN (${placeholders})`
  )
    .bind(...uniqueIds)
    .all<PreloadedDispenserRow>();

  const rowById = new Map<string, PreloadedDispenserRow>();
  for (const row of preloadResult.results ?? []) {
    rowById.set(row.id, row);
  }

  const validTargets: PreloadedDispenserRow[] = [];
  const skippedIds: string[] = [];

  for (const id of uniqueIds) {
    const row = rowById.get(id);
    if (!row || row.status !== 'PARKED' || row.entry_source !== 'DISPENSER') {
      skippedIds.push(id);
      continue;
    }
    validTargets.push(row);
  }

  if (validTargets.length === 0) {
    return jsonResponse<BulkCancelDispenserResponse>(
      {
        cancelled_count: 0,
        cancelled_ids: [],
        skipped_ids: skippedIds,
      },
      200
    );
  }

  const nowIso = new Date().toISOString();
  const formattedCancelReason = `Karcis Dispenser Iseng: ${cleanReason}`;
  const statements: D1PreparedStatement[] = [];
  const statementTargetIds: string[] = [];

  for (const target of validTargets) {
    const shiftIdForAudit =
      typeof target.entry_shift_id === 'number' ? target.entry_shift_id : null;
    const txBillingMonth = target.billing_month || nowIso.slice(0, 7);

    statements.push(
      context.env.DB.prepare(
        `UPDATE parking_transactions
         SET status = 'CANCELLED',
             amount = 0,
             cancel_reason = ?,
             cancelled_by = ?,
             cancelled_at = ?
         WHERE id = ? AND status = 'PARKED' AND entry_source = 'DISPENSER'`
      ).bind(formattedCancelReason, auth.user.id, nowIso, target.id)
    );
    statementTargetIds.push(target.id);

    statements.push(
      context.env.DB.prepare(
        `INSERT OR IGNORE INTO exception_audit_logs (
           id, transaction_id, ticket_number, plate_number, vehicle_type_name,
           normal_rate, action_type, reason_category, reason_notes, shift_id,
           actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
           reviewed_at, review_notes, billing_month, created_at
         )
         SELECT ?, ?, ?, ?, ?, ?, 'CANCELLED', 'Karcis Dispenser Iseng', ?, ?, ?, ?, 'APPROVED', ?, ?, ?, NULL, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM parking_transactions
           WHERE id = ? AND status = 'CANCELLED' AND cancelled_at = ?
         )`
      ).bind(
        crypto.randomUUID(),
        target.id,
        target.ticket_number,
        target.plate_number ?? '-',
        target.vehicle_name ?? 'Ditentukan di Keluar',
        target.flat_rate,
        cleanReason,
        shiftIdForAudit,
        auth.user.id,
        auth.user.full_name,
        auth.user.id,
        auth.user.full_name,
        nowIso,
        txBillingMonth,
        nowIso,
        target.id,
        nowIso
      )
    );
    statementTargetIds.push(target.id);
  }

  const cancelledIds: string[] = [];
  for (let start = 0; start < statements.length; start += D1_MAX_PAIR_STATEMENTS) {
    const chunk = statements.slice(start, start + D1_MAX_PAIR_STATEMENTS);
    const chunkTargetIds = statementTargetIds.slice(start, start + D1_MAX_PAIR_STATEMENTS);
    const batchResults = await context.env.DB.batch(chunk);

    // Inspect only the UPDATE statement at even indices (0, 2, 4, ...)
    for (let i = 0; i < batchResults.length; i += 2) {
      const targetId = chunkTargetIds[i];
      if (!targetId) continue;
      const changes = batchResults[i]?.meta?.changes ?? 0;
      if (changes > 0) {
        cancelledIds.push(targetId);
      } else {
        skippedIds.push(targetId);
      }
    }
  }

  return jsonResponse<BulkCancelDispenserResponse>(
    {
      cancelled_count: cancelledIds.length,
      cancelled_ids: cancelledIds,
      skipped_ids: skippedIds,
    },
    200
  );
};
