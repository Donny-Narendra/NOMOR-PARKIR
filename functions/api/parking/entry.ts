import type {
  ParkingEntryPayload,
  ParkingTransaction,
  VehicleType,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEVICE_PREFIX_REGEX = /^[1-9][1-9]$/;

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

  const plateNumber =
    typeof body.plate_number === 'string' ? body.plate_number.trim().toUpperCase() : '';
  const vehicleTypeId =
    typeof body.vehicle_type_id === 'number' ? Math.trunc(body.vehicle_type_id) : Number.NaN;
  const rawDevicePrefix =
    typeof body.device_prefix === 'string' ? body.device_prefix.trim() : undefined;

  if (rawDevicePrefix !== undefined && !DEVICE_PREFIX_REGEX.test(rawDevicePrefix)) {
    return errorResponse('Kode prefix perangkat harus 2 angka (11-99, tanpa angka 0).', 400);
  }
  const devicePrefix = rawDevicePrefix ?? '11';

  if (!plateNumber || plateNumber.length < 2 || plateNumber.length > 20) {
    return errorResponse('Plat nomor kendaraan wajib diisi (2–20 karakter).', 400);
  }

  if (!Number.isFinite(vehicleTypeId) || vehicleTypeId <= 0) {
    return errorResponse('Jenis kendaraan tidak valid.', 400);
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

  const vehicle = await context.env.DB.prepare(
    'SELECT id, name, flat_rate, shortcut_key, is_active FROM vehicle_types WHERE id = ? AND is_active = 1 LIMIT 1'
  )
    .bind(vehicleTypeId)
    .first<VehicleType>();

  if (!vehicle) {
    return errorResponse('Jenis kendaraan tidak ditemukan atau sedang nonaktif.', 400);
  }

  const now = new Date();
  const entryTime = now.toISOString();
  const datePrefix = entryTime.slice(0, 10);
  const billingMonth = entryTime.slice(0, 7);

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
  const ticketNumber = `${devicePrefix}${String(nextSeq).padStart(4, '0')}`;
  const txId =
    typeof body.id === 'string' && UUID_V4_REGEX.test(body.id) ? body.id : crypto.randomUUID();

  await context.env.DB.prepare(
    `INSERT INTO parking_transactions (
       id, ticket_number, plate_number, vehicle_type_id,
       entry_time, entry_shift_id, status, amount, is_vip, billing_month, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'PARKED', ?, 0, ?, ?)`
  )
    .bind(
      txId,
      ticketNumber,
      plateNumber,
      vehicle.id,
      entryTime,
      openShift.id,
      vehicle.flat_rate,
      billingMonth,
      entryTime
    )
    .run();

  const transaction: ParkingTransaction = {
    id: txId,
    ticket_number: ticketNumber,
    plate_number: plateNumber,
    vehicle_type_id: vehicle.id,
    vehicle_name: vehicle.name,
    flat_rate: vehicle.flat_rate,
    shortcut_key: vehicle.shortcut_key,
    entry_time: entryTime,
    exit_time: null,
    entry_shift_id: openShift.id,
    exit_shift_id: null,
    status: 'PARKED',
    payment_method: null,
    amount: vehicle.flat_rate,
    is_vip: 0,
    vip_reason: null,
    billing_month: billingMonth,
    created_at: entryTime,
  };

  return jsonResponse({ transaction }, 201);
};
