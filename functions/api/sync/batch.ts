import type {
  EntrySource,
  ParkingTransaction,
  PaymentMethod,
  ShiftRecord,
  SyncBatchFailedItem,
  SyncBatchPayload,
  SyncBatchResponse,
  SyncQueueItem,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';
import { computeLiveShiftTotals } from '../shifts/index';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const D1_MAX_BIND_PARAMS = 90;
const D1_MAX_BATCH_STATEMENTS = 35;

function isValidPaymentMethod(method: unknown): method is PaymentMethod {
  return method === 'CASH' || method === 'QRIS' || method === 'VIP';
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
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

  if (body.items.length === 0) {
    return jsonResponse<SyncBatchResponse>(
      {
        syncedKeys: [],
        skipped_already_completed: [],
        skipped_already_claimed: [],
        failed: [],
        activeShift: null,
      },
      200
    );
  }

  const items = body.items as SyncQueueItem[];
  const syncedKeys: string[] = [];
  const skippedAlreadyCompleted: string[] = [];
  const skippedAlreadyClaimed: string[] = [];
  const failed: SyncBatchFailedItem[] = [];

  // 1. Load user's current OPEN shift and process SHIFT_OPEN items first
  let openShiftRow =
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
       WHERE s.user_id = ? AND s.status = 'OPEN'
       ORDER BY s.id DESC LIMIT 1`
    )
      .bind(auth.user.id)
      .first<ShiftRecord>()) ?? null;

  const clientShiftIdMap = new Map<string, number>();

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem.idempotencyKey !== 'string' || !rawItem.payload) {
      continue;
    }
    if (rawItem.operation !== 'SHIFT_OPEN') {
      continue;
    }

    const payload = rawItem.payload;
    if (!UUID_V4_REGEX.test(payload.client_shift_id)) {
      failed.push({
        idempotencyKey: rawItem.idempotencyKey,
        error: 'UUID shift offline tidak valid.',
      });
      continue;
    }

    const openingCash =
      typeof payload.opening_cash === 'number' ? Math.trunc(payload.opening_cash) : Number.NaN;
    if (!Number.isFinite(openingCash) || openingCash < 0) {
      failed.push({
        idempotencyKey: rawItem.idempotencyKey,
        error: 'Saldo kas awal shift tidak valid.',
      });
      continue;
    }

    const openedAt =
      typeof payload.opened_at === 'string' && payload.opened_at.length > 0
        ? payload.opened_at
        : new Date().toISOString();

    const existingShift = await context.env.DB.prepare(
      'SELECT id FROM shifts WHERE user_id = ? AND opened_at = ? LIMIT 1'
    )
      .bind(auth.user.id, openedAt)
      .first<{ id: number }>();

    if (existingShift) {
      clientShiftIdMap.set(payload.client_shift_id, existingShift.id);
      syncedKeys.push(rawItem.idempotencyKey);
      continue;
    }

    if (openShiftRow && typeof openShiftRow.id === 'number') {
      clientShiftIdMap.set(payload.client_shift_id, openShiftRow.id);
      syncedKeys.push(rawItem.idempotencyKey);
      continue;
    }

    const insertedShift = await context.env.DB.prepare(
      `INSERT INTO shifts (user_id, opened_at, opening_cash, expected_cash, expected_qris, vip_count, status)
       VALUES (?, ?, ?, ?, 0, 0, 'OPEN')
       RETURNING id`
    )
      .bind(auth.user.id, openedAt, openingCash, openingCash)
      .first<{ id: number }>();

    if (!insertedShift) {
      failed.push({
        idempotencyKey: rawItem.idempotencyKey,
        error: 'Gagal menyinkronkan pembukaan shift offline.',
      });
      continue;
    }

    clientShiftIdMap.set(payload.client_shift_id, insertedShift.id);
    openShiftRow = {
      id: insertedShift.id,
      user_id: auth.user.id,
      user_full_name: auth.user.full_name,
      opened_at: openedAt,
      closed_at: null,
      opening_cash: openingCash,
      expected_cash: openingCash,
      actual_cash: null,
      expected_qris: 0,
      vip_count: 0,
      status: 'OPEN',
      verified_by: null,
      verified_by_name: null,
      notes: null,
    };
    syncedKeys.push(rawItem.idempotencyKey);
  }

  // 2. Collect unique numeric shift IDs, transaction IDs, and dispenser tickets for preloading in a single D1 batch
  const shiftIdSet = new Set<number>();
  const exitTxIdSet = new Set<string>();
  const entryTxIdSet = new Set<string>();
  const dispenserTicketSet = new Set<string>();
  const offlineClaimTicketSet = new Set<string>();
  let minDispenserDate: string | null = null;
  let maxDispenserDate: string | null = null;
  let hasInvalidDispenserDate = false;
  let minClaimDate: string | null = null;
  let maxClaimDate: string | null = null;
  let hasInvalidClaimDate = false;

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem.idempotencyKey !== 'string' || !rawItem.payload) {
      continue;
    }
    if (rawItem.operation === 'PARKING_ENTRY') {
      if (
        typeof rawItem.payload.entry_shift_id === 'number' &&
        Number.isFinite(rawItem.payload.entry_shift_id)
      ) {
        shiftIdSet.add(rawItem.payload.entry_shift_id);
      }
      if (typeof rawItem.payload.id === 'string' && UUID_V4_REGEX.test(rawItem.payload.id)) {
        entryTxIdSet.add(rawItem.payload.id);
      }
      if (rawItem.payload.entry_source === 'DISPENSER') {
        const ticket =
          typeof rawItem.payload.ticket_number === 'string'
            ? rawItem.payload.ticket_number.trim()
            : '';
        if (ticket.length > 0) {
          dispenserTicketSet.add(ticket);
        }
        const rawEntryTime =
          typeof rawItem.payload.entry_time === 'string' && rawItem.payload.entry_time.length >= 10
            ? rawItem.payload.entry_time.slice(0, 10)
            : new Date().toISOString().slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(rawEntryTime)) {
          if (minDispenserDate === null || rawEntryTime < minDispenserDate) {
            minDispenserDate = rawEntryTime;
          }
          if (maxDispenserDate === null || rawEntryTime > maxDispenserDate) {
            maxDispenserDate = rawEntryTime;
          }
        } else {
          hasInvalidDispenserDate = true;
        }
      }
    } else if (rawItem.operation === 'PARKING_EXIT' || rawItem.operation === 'CANCEL') {
      if (
        rawItem.operation === 'PARKING_EXIT' &&
        typeof rawItem.payload.exit_shift_id === 'number' &&
        Number.isFinite(rawItem.payload.exit_shift_id)
      ) {
        shiftIdSet.add(rawItem.payload.exit_shift_id);
      }
      if (
        typeof rawItem.payload.transaction_id === 'string' &&
        rawItem.payload.transaction_id.length > 0
      ) {
        exitTxIdSet.add(rawItem.payload.transaction_id);
      }
    } else if (rawItem.operation === 'OFFLINE_CLAIM') {
      if (
        typeof rawItem.payload.exit_shift_id === 'number' &&
        Number.isFinite(rawItem.payload.exit_shift_id)
      ) {
        shiftIdSet.add(rawItem.payload.exit_shift_id);
      }
      if (typeof rawItem.payload.id === 'string' && UUID_V4_REGEX.test(rawItem.payload.id)) {
        entryTxIdSet.add(rawItem.payload.id);
      }
      const claimTicket =
        typeof rawItem.payload.ticket_number === 'string'
          ? rawItem.payload.ticket_number.trim()
          : '';
      if (claimTicket.length > 0) {
        offlineClaimTicketSet.add(claimTicket);
      }
      const claimDateSource =
        typeof rawItem.payload.entry_time_estimate === 'string' &&
        rawItem.payload.entry_time_estimate.length >= 10
          ? rawItem.payload.entry_time_estimate
          : typeof rawItem.payload.exit_time === 'string' && rawItem.payload.exit_time.length >= 10
            ? rawItem.payload.exit_time
            : new Date().toISOString();
      const claimDate = claimDateSource.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(claimDate)) {
        if (minClaimDate === null || claimDate < minClaimDate) {
          minClaimDate = claimDate;
        }
        if (maxClaimDate === null || claimDate > maxClaimDate) {
          maxClaimDate = claimDate;
        }
      } else {
        hasInvalidClaimDate = true;
      }
    } else if (rawItem.operation === 'GATE_OVERRIDE') {
      if (
        typeof rawItem.payload.shift_id === 'number' &&
        Number.isInteger(rawItem.payload.shift_id) &&
        rawItem.payload.shift_id > 0
      ) {
        shiftIdSet.add(rawItem.payload.shift_id);
      }
    }
  }

  const latestShiftStmt = context.env.DB.prepare(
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
  ).bind(auth.user.id);

  const vehiclesStmt = context.env.DB.prepare('SELECT id, name, flat_rate FROM vehicle_types');

  const shiftIdChunks = chunkArray(Array.from(shiftIdSet), D1_MAX_BIND_PARAMS);
  const shiftCheckStmts = shiftIdChunks.map((chunk) => {
    const placeholders = chunk.map(() => '?').join(', ');
    return context.env.DB.prepare(`SELECT id FROM shifts WHERE id IN (${placeholders})`).bind(
      ...chunk
    );
  });

  const txIdSet = new Set<string>([...exitTxIdSet, ...entryTxIdSet]);
  const txIdChunks = chunkArray(Array.from(txIdSet), D1_MAX_BIND_PARAMS);
  const txCheckStmts = txIdChunks.map((chunk) => {
    const placeholders = chunk.map(() => '?').join(', ');
    return context.env.DB.prepare(
      `SELECT pt.id, pt.status, pt.ticket_number, pt.plate_number, pt.vehicle_type_id, pt.entry_shift_id, pt.billing_month, pt.entry_source, vt.name AS vehicle_name, COALESCE(vt.flat_rate, 0) AS flat_rate
       FROM parking_transactions pt
       LEFT JOIN vehicle_types vt ON vt.id = pt.vehicle_type_id
       WHERE pt.id IN (${placeholders})`
    ).bind(...chunk);
  });

  const useDateBounds =
    !hasInvalidDispenserDate && minDispenserDate !== null && maxDispenserDate !== null;
  const dispenserTicketChunks = chunkArray(
    Array.from(dispenserTicketSet),
    useDateBounds ? D1_MAX_BIND_PARAMS - 2 : D1_MAX_BIND_PARAMS
  );
  const dispenserCheckStmts = dispenserTicketChunks.map((chunk) => {
    const placeholders = chunk.map(() => '?').join(', ');
    if (useDateBounds && minDispenserDate !== null && maxDispenserDate !== null) {
      return context.env.DB.prepare(
        `SELECT ticket_number, substr(entry_time, 1, 10) AS entry_date
         FROM parking_transactions
         WHERE status = 'COMPLETED'
           AND entry_time >= ? AND entry_time < ?
           AND ticket_number IN (${placeholders})`
      ).bind(minDispenserDate, `${maxDispenserDate}\uffff`, ...chunk);
    }
    return context.env.DB.prepare(
      `SELECT ticket_number, substr(entry_time, 1, 10) AS entry_date
       FROM parking_transactions
       WHERE status = 'COMPLETED' AND ticket_number IN (${placeholders})`
    ).bind(...chunk);
  });

  const useClaimDateBounds =
    !hasInvalidClaimDate && minClaimDate !== null && maxClaimDate !== null;
  const offlineClaimTicketChunks = chunkArray(
    Array.from(offlineClaimTicketSet),
    useClaimDateBounds ? D1_MAX_BIND_PARAMS - 2 : D1_MAX_BIND_PARAMS
  );
  const offlineClaimCheckStmts = offlineClaimTicketChunks.map((chunk) => {
    const placeholders = chunk.map(() => '?').join(', ');
    if (useClaimDateBounds && minClaimDate !== null && maxClaimDate !== null) {
      return context.env.DB.prepare(
        `SELECT id, ticket_number, substr(entry_time, 1, 10) AS entry_date, status, entry_shift_id, billing_month, plate_number, vehicle_type_id
         FROM parking_transactions
         WHERE entry_time >= ? AND entry_time < ?
           AND ticket_number IN (${placeholders})`
      ).bind(minClaimDate, `${maxClaimDate}\uffff`, ...chunk);
    }
    return context.env.DB.prepare(
      `SELECT id, ticket_number, substr(entry_time, 1, 10) AS entry_date, status, entry_shift_id, billing_month, plate_number, vehicle_type_id
       FROM parking_transactions
       WHERE ticket_number IN (${placeholders})`
    ).bind(...chunk);
  });

  const preloadResults = await context.env.DB.batch([
    latestShiftStmt,
    vehiclesStmt,
    ...shiftCheckStmts,
    ...txCheckStmts,
    ...dispenserCheckStmts,
    ...offlineClaimCheckStmts,
  ]);

  const latestShiftRow =
    openShiftRow ?? ((preloadResults[0]?.results[0] as ShiftRecord | undefined) ?? null);

  const vehicleInfoMap = new Map<number, { name: string; flat_rate: number }>();
  for (const row of (preloadResults[1]?.results ?? []) as Array<{
    id: number;
    name: string;
    flat_rate: number;
  }>) {
    vehicleInfoMap.set(row.id, { name: row.name, flat_rate: row.flat_rate });
  }

  const validShiftIds = new Set<number>();
  const shiftOffset = 2;
  for (let i = 0; i < shiftCheckStmts.length; i++) {
    const rows = (preloadResults[shiftOffset + i]?.results ?? []) as Array<{ id: number }>;
    for (const row of rows) {
      validShiftIds.add(row.id);
    }
  }

  type PreloadedTx = Pick<
    ParkingTransaction,
    | 'id'
    | 'status'
    | 'ticket_number'
    | 'plate_number'
    | 'vehicle_type_id'
    | 'entry_shift_id'
    | 'billing_month'
    | 'entry_source'
    | 'vehicle_name'
    | 'flat_rate'
  >;

  interface PreloadedClaimTx {
    id: string;
    ticket_number: string;
    entry_date: string;
    status: ParkingTransaction['status'];
    entry_shift_id: number;
    billing_month: string;
    plate_number: string | null;
    vehicle_type_id: number | null;
  }

  const existingTxMap = new Map<string, PreloadedTx>();
  const txOffset = shiftOffset + shiftCheckStmts.length;
  for (let i = 0; i < txCheckStmts.length; i++) {
    const rows = (preloadResults[txOffset + i]?.results ?? []) as PreloadedTx[];
    for (const row of rows) {
      existingTxMap.set(row.id, row);
    }
  }

  const completedTicketDateSet = new Set<string>();
  const dispenserOffset = txOffset + txCheckStmts.length;
  for (let i = 0; i < dispenserCheckStmts.length; i++) {
    const rows = (preloadResults[dispenserOffset + i]?.results ?? []) as Array<{
      ticket_number: string;
      entry_date: string;
    }>;
    for (const row of rows) {
      completedTicketDateSet.add(`${row.ticket_number}|${row.entry_date}`);
    }
  }

  const preloadedClaimMap = new Map<string, PreloadedClaimTx>();
  const offlineClaimOffset = dispenserOffset + dispenserCheckStmts.length;
  for (let i = 0; i < offlineClaimCheckStmts.length; i++) {
    const rows = (preloadResults[offlineClaimOffset + i]?.results ?? []) as PreloadedClaimTx[];
    for (const row of rows) {
      const key = `${row.ticket_number}|${row.entry_date}`;
      const existingClaim = preloadedClaimMap.get(key);
      if (row.status === 'COMPLETED') {
        preloadedClaimMap.set(key, row);
      } else if (row.status === 'PARKED' && existingClaim?.status !== 'COMPLETED') {
        preloadedClaimMap.set(key, row);
      }
    }
  }

  const resolveShiftNumericId = (rawShiftId: number | string): number | undefined => {
    if (typeof rawShiftId === 'string') {
      const mapped = clientShiftIdMap.get(rawShiftId);
      if (mapped !== undefined) return mapped;
    } else if (validShiftIds.has(rawShiftId)) {
      return rawShiftId;
    }
    if (openShiftRow && typeof openShiftRow.id === 'number') {
      return openShiftRow.id;
    }
    if (latestShiftRow && typeof latestShiftRow.id === 'number') {
      return latestShiftRow.id;
    }
    return undefined;
  };

  type WriteStatementMeta = {
    operation:
      | 'PARKING_ENTRY'
      | 'PARKING_EXIT'
      | 'OFFLINE_CLAIM'
      | 'CANCEL'
      | 'AUDIT_LOG'
      | 'GATE_OVERRIDE';
    idempotencyKey: string;
    transactionId: string;
  };

  interface PendingEntryMeta {
    ticket_number: string;
    plate_number: string | null;
    vehicle_type_id: number | null;
    vehicle_name: string | null;
    flat_rate: number;
    billing_month: string;
    entry_shift_id: number;
  }

  const writeStatements: D1PreparedStatement[] = [];
  const writeStatementMeta: WriteStatementMeta[] = [];
  const pendingEntries = new Map<string, PendingEntryMeta>();
  const pendingDispenserByTicketDate = new Map<string, { id: string; meta: PendingEntryMeta }>();
  const pendingGateOverrideIds = new Set<string>();
  const isSupervisorOrAdmin =
    auth.user.role === 'PENGAWAS' || auth.user.role === 'ADMIN';

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem.idempotencyKey !== 'string') {
      continue;
    }

    if (rawItem.operation === 'PARKING_ENTRY') {
      const payload = rawItem.payload;
      if (!UUID_V4_REGEX.test(payload.id)) {
        failed.push({ idempotencyKey: rawItem.idempotencyKey, error: 'UUID transaksi tidak valid.' });
        continue;
      }

      if (existingTxMap.has(payload.id) || pendingEntries.has(payload.id)) {
        syncedKeys.push(rawItem.idempotencyKey);
        continue;
      }

      const ticketNumber =
        typeof payload.ticket_number === 'string' ? payload.ticket_number.trim() : '';
      if (!ticketNumber) {
        failed.push({ idempotencyKey: rawItem.idempotencyKey, error: 'Nomor karcis wajib diisi.' });
        continue;
      }

      const entryTime = payload.entry_time || new Date().toISOString();
      const entryDate = entryTime.slice(0, 10);
      const billingMonth = payload.billing_month || entryTime.slice(0, 7);
      const entrySource: EntrySource =
        payload.entry_source === 'DISPENSER' ? 'DISPENSER' : 'STAFF';

      let plate: string | null = null;
      let vehicleTypeId: number | null = null;
      let vehicleName: string | null = null;
      let flatRate = 0;

      if (entrySource === 'DISPENSER') {
        if (completedTicketDateSet.has(`${ticketNumber}|${entryDate}`)) {
          skippedAlreadyClaimed.push(rawItem.idempotencyKey);
          syncedKeys.push(rawItem.idempotencyKey);
          continue;
        }

        const rawPlate =
          typeof payload.plate_number === 'string' ? payload.plate_number.trim().toUpperCase() : '';
        plate = rawPlate.length > 0 ? rawPlate : null;

        if (payload.vehicle_type_id !== null && payload.vehicle_type_id !== undefined) {
          const vehicleInfo =
            typeof payload.vehicle_type_id === 'number'
              ? vehicleInfoMap.get(payload.vehicle_type_id)
              : undefined;
          if (!vehicleInfo) {
            failed.push({
              idempotencyKey: rawItem.idempotencyKey,
              error: 'Jenis kendaraan tidak ditemukan.',
            });
            continue;
          }
          vehicleTypeId = payload.vehicle_type_id;
          vehicleName = vehicleInfo.name;
          flatRate = vehicleInfo.flat_rate;
        } else {
          vehicleTypeId = null;
          vehicleName = null;
          flatRate = 0;
        }
      } else {
        const vehicleInfo =
          typeof payload.vehicle_type_id === 'number'
            ? vehicleInfoMap.get(payload.vehicle_type_id)
            : undefined;
        if (!vehicleInfo) {
          failed.push({
            idempotencyKey: rawItem.idempotencyKey,
            error: 'Jenis kendaraan tidak ditemukan.',
          });
          continue;
        }

        const staffPlate =
          typeof payload.plate_number === 'string' ? payload.plate_number.trim().toUpperCase() : '';
        if (!staffPlate) {
          failed.push({
            idempotencyKey: rawItem.idempotencyKey,
            error: 'Plat nomor kendaraan wajib diisi.',
          });
          continue;
        }

        plate = staffPlate;
        vehicleTypeId = payload.vehicle_type_id;
        vehicleName = vehicleInfo.name;
        flatRate = vehicleInfo.flat_rate;
      }

      const resolvedShiftId = resolveShiftNumericId(payload.entry_shift_id);
      if (resolvedShiftId === undefined) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Tidak ada shift yang valid untuk mencatat transaksi.',
        });
        continue;
      }

      writeStatements.push(
        context.env.DB.prepare(
          `INSERT OR IGNORE INTO parking_transactions (
             id, ticket_number, plate_number, vehicle_type_id, entry_source,
             entry_time, entry_shift_id, status, amount, is_vip, billing_month, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PARKED', ?, 0, ?, ?)`
        ).bind(
          payload.id,
          ticketNumber,
          plate,
          vehicleTypeId,
          entrySource,
          entryTime,
          resolvedShiftId,
          flatRate,
          billingMonth,
          entryTime
        )
      );
      writeStatementMeta.push({
        operation: 'PARKING_ENTRY',
        idempotencyKey: rawItem.idempotencyKey,
        transactionId: payload.id,
      });

      const entryMeta: PendingEntryMeta = {
        ticket_number: ticketNumber,
        plate_number: plate,
        vehicle_type_id: vehicleTypeId,
        vehicle_name: vehicleName,
        flat_rate: flatRate,
        billing_month: billingMonth,
        entry_shift_id: resolvedShiftId,
      };
      pendingEntries.set(payload.id, entryMeta);
      if (entrySource === 'DISPENSER') {
        pendingDispenserByTicketDate.set(`${ticketNumber}|${entryDate}`, {
          id: payload.id,
          meta: entryMeta,
        });
      }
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

      const existingTx = existingTxMap.get(payload.transaction_id);
      const pendingEntry = pendingEntries.get(payload.transaction_id);

      if (!existingTx && !pendingEntry) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Transaksi parkir belum ditemukan di server.',
        });
        continue;
      }

      if (existingTx?.status === 'COMPLETED') {
        skippedAlreadyCompleted.push(rawItem.idempotencyKey);
        syncedKeys.push(rawItem.idempotencyKey);
        continue;
      }

      const prevVehicleTypeId: number | null = existingTx
        ? existingTx.vehicle_type_id
        : (pendingEntry?.vehicle_type_id ?? null);
      const prevVehicleName = existingTx
        ? (existingTx.vehicle_name ?? '-')
        : (pendingEntry?.vehicle_name ?? '-');
      const prevFlatRate = existingTx ? existingTx.flat_rate : (pendingEntry?.flat_rate ?? 0);
      const downgradeReason =
        typeof payload.downgrade_reason === 'string' ? payload.downgrade_reason.trim() : '';

      let finalVehicleTypeId: number;
      let finalVehicleName: string;
      let finalFlatRate: number;
      let isDowngrade = false;
      let rateDiff = 0;

      if (prevVehicleTypeId === null) {
        const targetVehicle =
          typeof payload.vehicle_type_id === 'number'
            ? vehicleInfoMap.get(payload.vehicle_type_id)
            : undefined;
        if (typeof payload.vehicle_type_id !== 'number' || !targetVehicle) {
          failed.push({
            idempotencyKey: rawItem.idempotencyKey,
            error: 'Jenis kendaraan wajib dipilih untuk karcis dispenser umum.',
          });
          continue;
        }
        finalVehicleTypeId = payload.vehicle_type_id;
        finalVehicleName = targetVehicle.name;
        finalFlatRate = targetVehicle.flat_rate;
      } else {
        finalVehicleTypeId = prevVehicleTypeId;
        finalVehicleName = prevVehicleName;
        finalFlatRate = prevFlatRate;

        if (
          payload.vehicle_type_id !== undefined &&
          payload.vehicle_type_id !== null &&
          payload.vehicle_type_id !== prevVehicleTypeId
        ) {
          const targetVehicle =
            typeof payload.vehicle_type_id === 'number'
              ? vehicleInfoMap.get(payload.vehicle_type_id)
              : undefined;
          if (typeof payload.vehicle_type_id !== 'number' || !targetVehicle) {
            failed.push({
              idempotencyKey: rawItem.idempotencyKey,
              error: 'Jenis kendaraan tidak ditemukan.',
            });
            continue;
          }
          if (targetVehicle.flat_rate < prevFlatRate) {
            if (!downgradeReason) {
              failed.push({
                idempotencyKey: rawItem.idempotencyKey,
                error: 'Alasan penurunan kategori kendaraan wajib diisi.',
              });
              continue;
            }
            isDowngrade = true;
            rateDiff = prevFlatRate - targetVehicle.flat_rate;
          }
          finalVehicleTypeId = payload.vehicle_type_id;
          finalVehicleName = targetVehicle.name;
          finalFlatRate = targetVehicle.flat_rate;
        }
      }

      const resolvedExitShiftId = resolveShiftNumericId(payload.exit_shift_id) ?? null;
      const isVip = payload.payment_method === 'VIP' ? 1 : 0;
      const amount = payload.payment_method === 'VIP' ? 0 : finalFlatRate;
      const vipReason =
        payload.payment_method === 'VIP' ? (payload.vip_reason?.trim() ?? null) : null;
      const exitTime = payload.exit_time || new Date().toISOString();

      writeStatements.push(
        context.env.DB.prepare(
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
        ).bind(
          finalVehicleTypeId,
          exitTime,
          resolvedExitShiftId,
          payload.payment_method,
          amount,
          isVip,
          vipReason,
          payload.transaction_id
        )
      );
      writeStatementMeta.push({
        operation: 'PARKING_EXIT',
        idempotencyKey: rawItem.idempotencyKey,
        transactionId: payload.transaction_id,
      });

      const ticketNumber = existingTx?.ticket_number ?? pendingEntry?.ticket_number ?? '-';
      const plateNumber = existingTx?.plate_number ?? pendingEntry?.plate_number ?? '-';
      const billingMonth =
        existingTx?.billing_month ?? pendingEntry?.billing_month ?? exitTime.slice(0, 7);
      const shiftIdForAudit =
        resolvedExitShiftId ??
        (typeof existingTx?.entry_shift_id === 'number'
          ? existingTx.entry_shift_id
          : pendingEntry?.entry_shift_id ?? null);

      if (payload.payment_method === 'VIP' && vipReason) {
        const vipReasonNotes = isDowngrade
          ? `Downgrade ${prevVehicleName} -> ${finalVehicleName} (selisih Rp ${rateDiff}): ${downgradeReason}`
          : null;
        writeStatements.push(
          context.env.DB.prepare(
            `INSERT OR IGNORE INTO exception_audit_logs (
               id, transaction_id, ticket_number, plate_number, vehicle_type_name,
               normal_rate, action_type, reason_category, reason_notes, shift_id,
               actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
               reviewed_at, review_notes, billing_month, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, 'VIP', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
          ).bind(
            crypto.randomUUID(),
            payload.transaction_id,
            ticketNumber,
            plateNumber,
            finalVehicleName,
            finalFlatRate,
            vipReason,
            vipReasonNotes,
            shiftIdForAudit,
            auth.user.id,
            auth.user.full_name,
            isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW',
            isSupervisorOrAdmin ? auth.user.id : null,
            isSupervisorOrAdmin ? auth.user.full_name : null,
            isSupervisorOrAdmin ? exitTime : null,
            billingMonth,
            exitTime
          )
        );
        writeStatementMeta.push({
          operation: 'AUDIT_LOG',
          idempotencyKey: rawItem.idempotencyKey,
          transactionId: payload.transaction_id,
        });
      } else if (isDowngrade) {
        writeStatements.push(
          context.env.DB.prepare(
            `INSERT OR IGNORE INTO exception_audit_logs (
               id, transaction_id, ticket_number, plate_number, vehicle_type_name,
               normal_rate, action_type, reason_category, reason_notes, shift_id,
               actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
               reviewed_at, review_notes, billing_month, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, 'DOWNGRADE', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
          ).bind(
            crypto.randomUUID(),
            payload.transaction_id,
            ticketNumber,
            plateNumber,
            `${prevVehicleName} -> ${finalVehicleName}`,
            rateDiff,
            'Penurunan Kategori Kendaraan',
            downgradeReason,
            shiftIdForAudit,
            auth.user.id,
            auth.user.full_name,
            isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW',
            isSupervisorOrAdmin ? auth.user.id : null,
            isSupervisorOrAdmin ? auth.user.full_name : null,
            isSupervisorOrAdmin ? exitTime : null,
            billingMonth,
            exitTime
          )
        );
        writeStatementMeta.push({
          operation: 'AUDIT_LOG',
          idempotencyKey: rawItem.idempotencyKey,
          transactionId: payload.transaction_id,
        });
      }

      syncedKeys.push(rawItem.idempotencyKey);
      continue;
    }

    if (rawItem.operation === 'OFFLINE_CLAIM') {
      const payload = rawItem.payload;
      if (!UUID_V4_REGEX.test(payload.id)) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'UUID klaim offline tidak valid.',
        });
        continue;
      }

      const ticketNumber =
        typeof payload.ticket_number === 'string' ? payload.ticket_number.trim() : '';
      if (!/^[1-9][1-9]\d{4}$/.test(ticketNumber)) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Nomor karcis harus 6 digit angka valid.',
        });
        continue;
      }

      const vehicleInfo =
        typeof payload.vehicle_type_id === 'number'
          ? vehicleInfoMap.get(payload.vehicle_type_id)
          : undefined;
      if (!vehicleInfo) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Jenis kendaraan tidak ditemukan.',
        });
        continue;
      }

      if (!isValidPaymentMethod(payload.payment_method)) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Metode pembayaran tidak valid.',
        });
        continue;
      }

      const vipReason = typeof payload.vip_reason === 'string' ? payload.vip_reason.trim() : '';
      if (payload.payment_method === 'VIP' && !vipReason) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Alasan Gratis / VIP wajib diisi.',
        });
        continue;
      }

      const resolvedExitShiftId = resolveShiftNumericId(payload.exit_shift_id);
      if (resolvedExitShiftId === undefined) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Tidak ada shift yang valid untuk mencatat klaim offline.',
        });
        continue;
      }

      const exitTime =
        typeof payload.exit_time === 'string' && payload.exit_time.length > 0
          ? payload.exit_time
          : new Date().toISOString();
      const entryTime =
        typeof payload.entry_time_estimate === 'string' && payload.entry_time_estimate.length > 0
          ? payload.entry_time_estimate
          : exitTime;
      const entryDate = entryTime.slice(0, 10);
      const billingMonth = exitTime.slice(0, 7);
      const ticketDateKey = `${ticketNumber}|${entryDate}`;

      const existingById = existingTxMap.get(payload.id);
      const preloadedClaim = preloadedClaimMap.get(ticketDateKey);
      const pendingDispenser = pendingDispenserByTicketDate.get(ticketDateKey);

      if (
        existingById?.status === 'COMPLETED' ||
        preloadedClaim?.status === 'COMPLETED' ||
        completedTicketDateSet.has(ticketDateKey)
      ) {
        skippedAlreadyCompleted.push(rawItem.idempotencyKey);
        syncedKeys.push(rawItem.idempotencyKey);
        continue;
      }

      const isVip = payload.payment_method === 'VIP' ? 1 : 0;
      const amount = payload.payment_method === 'VIP' ? 0 : vehicleInfo.flat_rate;
      const finalVipReason = payload.payment_method === 'VIP' ? vipReason : null;

      let targetTxId = payload.id;
      let targetPlateNumber = '-';
      let targetBillingMonth = billingMonth;

      if (preloadedClaim?.status === 'PARKED') {
        targetTxId = preloadedClaim.id;
        targetPlateNumber = preloadedClaim.plate_number ?? '-';
        targetBillingMonth = preloadedClaim.billing_month || billingMonth;

        writeStatements.push(
          context.env.DB.prepare(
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
          ).bind(
            payload.vehicle_type_id,
            exitTime,
            resolvedExitShiftId,
            payload.payment_method,
            amount,
            isVip,
            finalVipReason,
            preloadedClaim.id
          )
        );
        writeStatementMeta.push({
          operation: 'OFFLINE_CLAIM',
          idempotencyKey: rawItem.idempotencyKey,
          transactionId: preloadedClaim.id,
        });
      } else if (pendingDispenser) {
        targetTxId = pendingDispenser.id;
        targetPlateNumber = pendingDispenser.meta.plate_number ?? '-';
        targetBillingMonth = pendingDispenser.meta.billing_month || billingMonth;

        writeStatements.push(
          context.env.DB.prepare(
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
          ).bind(
            payload.vehicle_type_id,
            exitTime,
            resolvedExitShiftId,
            payload.payment_method,
            amount,
            isVip,
            finalVipReason,
            pendingDispenser.id
          )
        );
        writeStatementMeta.push({
          operation: 'OFFLINE_CLAIM',
          idempotencyKey: rawItem.idempotencyKey,
          transactionId: pendingDispenser.id,
        });
      } else {
        writeStatements.push(
          context.env.DB.prepare(
            `INSERT OR IGNORE INTO parking_transactions (
               id, ticket_number, plate_number, vehicle_type_id, entry_source,
               entry_time, exit_time, entry_shift_id, exit_shift_id,
               status, payment_method, amount, is_vip, vip_reason, billing_month, created_at
             ) VALUES (?, ?, NULL, ?, 'DISPENSER', ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?)`
          ).bind(
            payload.id,
            ticketNumber,
            payload.vehicle_type_id,
            entryTime,
            exitTime,
            resolvedExitShiftId,
            resolvedExitShiftId,
            payload.payment_method,
            amount,
            isVip,
            finalVipReason,
            billingMonth,
            exitTime
          )
        );
        writeStatementMeta.push({
          operation: 'OFFLINE_CLAIM',
          idempotencyKey: rawItem.idempotencyKey,
          transactionId: payload.id,
        });
      }

      if (payload.payment_method === 'VIP' && vipReason) {
        writeStatements.push(
          context.env.DB.prepare(
            `INSERT OR IGNORE INTO exception_audit_logs (
               id, transaction_id, ticket_number, plate_number, vehicle_type_name,
               normal_rate, action_type, reason_category, reason_notes, shift_id,
               actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
               reviewed_at, review_notes, billing_month, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, 'VIP', ?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
          ).bind(
            crypto.randomUUID(),
            targetTxId,
            ticketNumber,
            targetPlateNumber,
            vehicleInfo.name,
            vehicleInfo.flat_rate,
            vipReason,
            resolvedExitShiftId,
            auth.user.id,
            auth.user.full_name,
            isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW',
            isSupervisorOrAdmin ? auth.user.id : null,
            isSupervisorOrAdmin ? auth.user.full_name : null,
            isSupervisorOrAdmin ? exitTime : null,
            targetBillingMonth,
            exitTime
          )
        );
        writeStatementMeta.push({
          operation: 'AUDIT_LOG',
          idempotencyKey: rawItem.idempotencyKey,
          transactionId: targetTxId,
        });
      }

      completedTicketDateSet.add(ticketDateKey);
      syncedKeys.push(rawItem.idempotencyKey);
      continue;
    }

    if (rawItem.operation === 'CANCEL') {
      const payload = rawItem.payload;
      const reasonCategory =
        typeof payload.reason_category === 'string' ? payload.reason_category.trim() : '';
      const reasonNotes =
        typeof payload.reason_notes === 'string' ? payload.reason_notes.trim() : '';

      if (!reasonCategory) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Alasan pembatalan wajib diisi.',
        });
        continue;
      }
      if (reasonCategory === 'Lainnya' && reasonNotes.length < 5) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Catatan alasan "Lainnya" wajib minimal 5 karakter.',
        });
        continue;
      }

      const existingTx = existingTxMap.get(payload.transaction_id);
      const pendingEntry = pendingEntries.get(payload.transaction_id);

      if (!existingTx && !pendingEntry) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Transaksi parkir belum ditemukan di server.',
        });
        continue;
      }

      if (existingTx?.status === 'CANCELLED') {
        syncedKeys.push(rawItem.idempotencyKey);
        continue;
      }

      if (auth.user.role === 'PETUGAS' && existingTx && existingTx.status !== 'PARKED') {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Petugas hanya dapat membatalkan transaksi berstatus PARKED.',
        });
        continue;
      }

      const cancelledAt = payload.cancelled_at || new Date().toISOString();
      const formattedReason = reasonNotes
        ? `${reasonCategory}: ${reasonNotes}`
        : reasonCategory;

      const ticketNumber = existingTx?.ticket_number ?? pendingEntry?.ticket_number ?? '-';
      const plateNumber = existingTx?.plate_number ?? pendingEntry?.plate_number ?? '-';
      const vehicleName =
        existingTx?.vehicle_name ?? pendingEntry?.vehicle_name ?? 'Ditentukan di Keluar';
      const normalRate = existingTx?.flat_rate ?? pendingEntry?.flat_rate ?? 0;
      const billingMonth =
        existingTx?.billing_month ?? pendingEntry?.billing_month ?? cancelledAt.slice(0, 7);
      const shiftIdForAudit =
        typeof existingTx?.entry_shift_id === 'number'
          ? existingTx.entry_shift_id
          : pendingEntry?.entry_shift_id ?? (openShiftRow && typeof openShiftRow.id === 'number' ? openShiftRow.id : null);

      writeStatements.push(
        context.env.DB.prepare(
          `UPDATE parking_transactions
           SET status = 'CANCELLED',
               amount = 0,
               cancel_reason = ?,
               cancelled_by = ?,
               cancelled_at = ?
           WHERE id = ? AND status IN ('PARKED', 'COMPLETED')`
        ).bind(formattedReason, auth.user.id, cancelledAt, payload.transaction_id)
      );
      writeStatementMeta.push({
        operation: 'CANCEL',
        idempotencyKey: rawItem.idempotencyKey,
        transactionId: payload.transaction_id,
      });

      writeStatements.push(
        context.env.DB.prepare(
          `INSERT OR IGNORE INTO exception_audit_logs (
             id, transaction_id, ticket_number, plate_number, vehicle_type_name,
             normal_rate, action_type, reason_category, reason_notes, shift_id,
             actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
             reviewed_at, review_notes, billing_month, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'CANCELLED', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
        ).bind(
          crypto.randomUUID(),
          payload.transaction_id,
          ticketNumber,
          plateNumber,
          vehicleName,
          normalRate,
          reasonCategory,
          reasonNotes || null,
          shiftIdForAudit,
          auth.user.id,
          auth.user.full_name,
          isSupervisorOrAdmin ? 'APPROVED' : 'PENDING_REVIEW',
          isSupervisorOrAdmin ? auth.user.id : null,
          isSupervisorOrAdmin ? auth.user.full_name : null,
          isSupervisorOrAdmin ? cancelledAt : null,
          billingMonth,
          cancelledAt
        )
      );
      writeStatementMeta.push({
        operation: 'AUDIT_LOG',
        idempotencyKey: rawItem.idempotencyKey,
        transactionId: payload.transaction_id,
      });

      syncedKeys.push(rawItem.idempotencyKey);
      continue;
    }

    if (rawItem.operation === 'GATE_OVERRIDE') {
      const payload = rawItem.payload;
      if (typeof payload.id !== 'string' || !UUID_V4_REGEX.test(payload.id)) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'UUID audit portal darurat tidak valid.',
        });
        continue;
      }

      if (pendingGateOverrideIds.has(payload.id)) {
        syncedKeys.push(rawItem.idempotencyKey);
        continue;
      }

      if (payload.gate_channel !== 'CH1' && payload.gate_channel !== 'CH2') {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Channel portal darurat harus CH1 atau CH2.',
        });
        continue;
      }

      const reasonCategory =
        typeof payload.reason_category === 'string' ? payload.reason_category.trim() : '';
      if (reasonCategory.length < 2 || reasonCategory.length > 80) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Kategori alasan portal darurat wajib diisi (2–80 karakter).',
        });
        continue;
      }

      const reasonNotes =
        typeof payload.reason_notes === 'string' ? payload.reason_notes.trim() : '';
      if (reasonNotes.length > 240) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Catatan alasan portal darurat maksimal 240 karakter.',
        });
        continue;
      }
      if (reasonCategory === 'Lainnya' && reasonNotes.length < 3) {
        failed.push({
          idempotencyKey: rawItem.idempotencyKey,
          error: 'Catatan alasan "Lainnya" wajib diisi minimal 3 karakter.',
        });
        continue;
      }

      const parsedCreatedMs =
        typeof payload.created_at === 'string' ? Date.parse(payload.created_at) : Number.NaN;
      const createdAt = !Number.isNaN(parsedCreatedMs)
        ? new Date(parsedCreatedMs).toISOString()
        : new Date().toISOString();
      const billingMonth = createdAt.slice(0, 7);

      let resolvedShiftId: number | null = null;
      if (typeof payload.shift_id === 'string') {
        const mappedShiftId = clientShiftIdMap.get(payload.shift_id);
        if (mappedShiftId !== undefined) {
          resolvedShiftId = mappedShiftId;
        }
      } else if (
        typeof payload.shift_id === 'number' &&
        validShiftIds.has(payload.shift_id)
      ) {
        resolvedShiftId = payload.shift_id;
      }
      if (resolvedShiftId === null && openShiftRow && typeof openShiftRow.id === 'number') {
        resolvedShiftId = openShiftRow.id;
      }

      const transactionId = `GATE-${payload.id}`;
      const ticketNumber = payload.gate_channel === 'CH1' ? 'PORTAL-CH1' : 'PORTAL-CH2';
      const vehicleTypeName =
        payload.gate_channel === 'CH1' ? 'Portal Masuk (CH1)' : 'Portal Keluar (CH2)';

      writeStatements.push(
        context.env.DB.prepare(
          `INSERT OR IGNORE INTO exception_audit_logs (
             id, transaction_id, ticket_number, plate_number, vehicle_type_name,
             normal_rate, action_type, reason_category, reason_notes, shift_id,
             actor_user_id, actor_name, review_status, reviewed_by, reviewed_by_name,
             reviewed_at, review_notes, billing_month, created_at
           ) VALUES (?, ?, ?, 'MANUAL OVERRIDE', ?, 0, 'GATE_OVERRIDE', ?, ?, ?, ?, ?, 'PENDING_REVIEW', NULL, NULL, NULL, NULL, ?, ?)`
        ).bind(
          payload.id,
          transactionId,
          ticketNumber,
          vehicleTypeName,
          reasonCategory,
          reasonNotes || null,
          resolvedShiftId,
          auth.user.id,
          auth.user.full_name,
          billingMonth,
          createdAt
        )
      );
      writeStatementMeta.push({
        operation: 'GATE_OVERRIDE',
        idempotencyKey: rawItem.idempotencyKey,
        transactionId,
      });

      pendingGateOverrideIds.add(payload.id);
      syncedKeys.push(rawItem.idempotencyKey);
    }
  }

  for (let start = 0; start < writeStatements.length; start += D1_MAX_BATCH_STATEMENTS) {
    const batchChunk = writeStatements.slice(start, start + D1_MAX_BATCH_STATEMENTS);
    const metaChunk = writeStatementMeta.slice(start, start + D1_MAX_BATCH_STATEMENTS);
    const batchResults = await context.env.DB.batch(batchChunk);

    for (let i = 0; i < batchResults.length; i++) {
      const meta = metaChunk[i];
      if (
        !meta ||
        (meta.operation !== 'PARKING_EXIT' && meta.operation !== 'OFFLINE_CLAIM')
      ) {
        continue;
      }
      const changes = batchResults[i]?.meta?.changes ?? 0;
      if (changes === 0) {
        const latest = await context.env.DB.prepare(
          'SELECT status FROM parking_transactions WHERE id = ? LIMIT 1'
        )
          .bind(meta.transactionId)
          .first<{ status: string }>();
        if (latest?.status === 'COMPLETED' && !skippedAlreadyCompleted.includes(meta.idempotencyKey)) {
          skippedAlreadyCompleted.push(meta.idempotencyKey);
        }
      }
    }
  }

  let updatedActiveShift: ShiftRecord | null = null;
  if (openShiftRow) {
    updatedActiveShift = await computeLiveShiftTotals(context.env.DB, openShiftRow);
    const shiftTotalsChanged =
      updatedActiveShift.expected_cash !== openShiftRow.expected_cash ||
      updatedActiveShift.expected_qris !== openShiftRow.expected_qris ||
      updatedActiveShift.vip_count !== openShiftRow.vip_count;

    if (shiftTotalsChanged) {
      await context.env.DB.prepare(
        `UPDATE shifts
         SET expected_cash = ?, expected_qris = ?, vip_count = ?
         WHERE id = ?
           AND (expected_cash != ? OR expected_qris != ? OR vip_count != ?)`
      )
        .bind(
          updatedActiveShift.expected_cash,
          updatedActiveShift.expected_qris,
          updatedActiveShift.vip_count,
          openShiftRow.id,
          updatedActiveShift.expected_cash,
          updatedActiveShift.expected_qris,
          updatedActiveShift.vip_count
        )
        .run();
    }
  }

  return jsonResponse<SyncBatchResponse>(
    {
      syncedKeys,
      skipped_already_completed: skippedAlreadyCompleted,
      skipped_already_claimed: skippedAlreadyClaimed,
      failed,
      activeShift: updatedActiveShift,
    },
    200
  );
};
