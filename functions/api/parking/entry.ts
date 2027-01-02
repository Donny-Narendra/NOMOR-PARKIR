import type {
  EntrySource,
  ParkingEntryPayload,
  ParkingTransaction,
  VehicleType,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEVICE_PREFIX_REGEX = /^[1-9][1-9]$/;
const TICKET_NUMBER_REGEX = /^[1-9][1-9]\d{4}$/;

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<ParkingEntryPayload>;
  try {
    body = (await context.request.json()) as Partial<ParkingEntryPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  let entrySource: EntrySource = 'STAFF';
  if (body.entry_source !== undefined) {
    if (body.entry_source !== 'STAFF' && body.entry_source !== 'DISPENSER') {
      return errorResponse('entry_source harus STAFF atau DISPENSER.', 400);
    }
    entrySource = body.entry_source;
  }

  const rawDevicePrefix =
    typeof body.device_prefix === 'string' ? body.device_prefix.trim() : undefined;

  if (rawDevicePrefix !== undefined && !DEVICE_PREFIX_REGEX.test(rawDevicePrefix)) {
    return errorResponse('Kode prefix perangkat harus 2 angka (11-99, tanpa angka 0).', 400);
  }
  const devicePrefix = rawDevicePrefix ?? '11';

  let suppliedTicketNumber: string | null = null;
  if (body.ticket_number !== undefined && body.ticket_number !== null) {
    if (typeof body.ticket_number !== 'string') {
      return errorResponse(
        'Nomor karcis harus berupa string 6 digit angka valid.',
        400
      );
    }
    const trimmedTicket = body.ticket_number.trim();
    if (!TICKET_NUMBER_REGEX.test(trimmedTicket)) {
      return errorResponse(
        'Nomor karcis harus 6 digit angka valid (prefix 11-99 tanpa 0 + 4 digit urut).',
        400
      );
    }
    suppliedTicketNumber = trimmedTicket;
  }

  let entryTime = new Date().toISOString();
  if (body.entry_time !== undefined && body.entry_time !== null) {
    if (typeof body.entry_time !== 'string') {
      return errorResponse('Format entry_time harus berupa string ISO 8601.', 400);
    }
    const trimmedEntryTime = body.entry_time.trim();
    if (trimmedEntryTime.length > 0) {
      const parsedEntryMs = Date.parse(trimmedEntryTime);
      if (Number.isNaN(parsedEntryMs)) {
        return errorResponse('Format entry_time ISO tidak valid.', 400);
      }
      entryTime = new Date(parsedEntryMs).toISOString();
    }
  }

  let plateNumber: string | null = null;
  let vehicleTypeId: number | null = null;

  if (entrySource === 'STAFF') {
    const normalizedPlate =
      typeof body.plate_number === 'string' ? body.plate_number.trim().toUpperCase() : '';
    const parsedVehicleId =
      typeof body.vehicle_type_id === 'number' ? Math.trunc(body.vehicle_type_id) : Number.NaN;

    if (!normalizedPlate || normalizedPlate.length < 2 || normalizedPlate.length > 20) {
      return errorResponse('Plat nomor kendaraan wajib diisi (2–20 karakter).', 400);
    }

    if (!Number.isFinite(parsedVehicleId) || parsedVehicleId <= 0) {
      return errorResponse('Jenis kendaraan tidak valid.', 400);
    }

    plateNumber = normalizedPlate;
    vehicleTypeId = parsedVehicleId;
  } else {
    if (body.plate_number !== undefined && body.plate_number !== null) {
      if (typeof body.plate_number !== 'string') {
        return errorResponse('Plat nomor kendaraan harus berupa teks atau null.', 400);
      }
      const trimmedPlate = body.plate_number.trim().toUpperCase();
      if (trimmedPlate.length > 20) {
        return errorResponse('Plat nomor kendaraan maksimal 20 karakter.', 400);
      }
      plateNumber = trimmedPlate.length > 0 ? trimmedPlate : null;
    }

    if (body.vehicle_type_id !== undefined && body.vehicle_type_id !== null) {
      if (
        typeof body.vehicle_type_id !== 'number' ||
        !Number.isFinite(body.vehicle_type_id) ||
        !Number.isInteger(body.vehicle_type_id) ||
        body.vehicle_type_id <= 0
      ) {
        return errorResponse('Jenis kendaraan tidak valid.', 400);
      }
      vehicleTypeId = body.vehicle_type_id;
    }
  }

  const openShift = await context.env.DB.prepare(
    "SELECT id FROM shifts WHERE user_id = ? AND status = 'OPEN' ORDER BY id DESC LIMIT 1"
  )
    .bind(auth.user.id)
    .first<{ id: number }>();

  if (!openShift) {
    return errorResponse(
      'Belum ada shift aktif. Buka shift terlebih dahulu di menu Manajemen Shift.',
      400
    );
  }

  let vehicle: VehicleType | null = null;
  if (vehicleTypeId !== null) {
    const foundVehicle = await context.env.DB.prepare(
      'SELECT id, name, flat_rate, shortcut_key, is_active FROM vehicle_types WHERE id = ? AND is_active = 1 LIMIT 1'
    )
      .bind(vehicleTypeId)
      .first<VehicleType>();

    if (!foundVehicle) {
      return errorResponse('Jenis kendaraan tidak ditemukan atau sedang nonaktif.', 400);
    }
    vehicle = foundVehicle;
  }

  const datePrefix = entryTime.slice(0, 10);
  const billingMonth = entryTime.slice(0, 7);

  let ticketNumber: string;
  if (suppliedTicketNumber !== null) {
    ticketNumber = suppliedTicketNumber;
  } else {
    const seqRow = await context.env.DB.prepare(
      `SELECT MAX(CAST(SUBSTR(ticket_number, 3) AS INTEGER)) AS max_seq
       FROM parking_transactions
       WHERE entry_time >= ? AND entry_time <= ?
         AND length(ticket_number) = 6
         AND ticket_number LIKE ?`
    )
      .bind(`${datePrefix}T00:00:00.000Z`, `${datePrefix}T23:59:59.999Z`, `${devicePrefix}%`)
      .first<{ max_seq: number | null }>();

    const nextSeq = Math.min(9999, (seqRow?.max_seq ?? 0) + 1);
    ticketNumber = `${devicePrefix}${String(nextSeq).padStart(4, '0')}`;
  }

  const txId =
    typeof body.id === 'string' && UUID_V4_REGEX.test(body.id) ? body.id : crypto.randomUUID();

  const resolvedRate = vehicle ? vehicle.flat_rate : 0;

  const insertResult = await context.env.DB.prepare(
    `INSERT OR IGNORE INTO parking_transactions (
       id, ticket_number, plate_number, vehicle_type_id, entry_source,
       entry_time, entry_shift_id, status, amount, is_vip, billing_month, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PARKED', ?, 0, ?, ?)`
  )
    .bind(
      txId,
      ticketNumber,
      plateNumber,
      vehicle ? vehicle.id : null,
      entrySource,
      entryTime,
      openShift.id,
      resolvedRate,
      billingMonth,
      entryTime
    )
    .run();

  if ((insertResult.meta?.changes ?? 0) === 0) {
    const existingTx = await context.env.DB.prepare(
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
         pt.reprint_count,
         pt.billing_month,
         pt.created_at
       FROM parking_transactions pt
       LEFT JOIN vehicle_types vt ON vt.id = pt.vehicle_type_id
       WHERE pt.id = ? LIMIT 1`
    )
      .bind(txId)
      .first<ParkingTransaction>();

    if (existingTx) {
      return jsonResponse({ transaction: existingTx }, 201);
    }
  }

  const transaction: ParkingTransaction = {
    id: txId,
    ticket_number: ticketNumber,
    plate_number: plateNumber,
    vehicle_type_id: vehicle ? vehicle.id : null,
    vehicle_name: vehicle ? vehicle.name : null,
    flat_rate: resolvedRate,
    shortcut_key: vehicle ? vehicle.shortcut_key : null,
    entry_source: entrySource,
    entry_time: entryTime,
    exit_time: null,
    entry_shift_id: openShift.id,
    exit_shift_id: null,
    status: 'PARKED',
    payment_method: null,
    amount: resolvedRate,
    is_vip: 0,
    vip_reason: null,
    billing_month: billingMonth,
    created_at: entryTime,
  };

  return jsonResponse({ transaction }, 201);
};
