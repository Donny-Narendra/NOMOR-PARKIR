import type { CreateVehiclePayload, VehicleType } from '../../../../src/types/domain';
import { requireRoles } from '../../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../../_lib/types';

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  const result = await context.env.DB.prepare(
    'SELECT id, name, flat_rate, shortcut_key, is_active FROM vehicle_types ORDER BY shortcut_key ASC, id ASC'
  ).all<VehicleType>();

  return jsonResponse({ vehicles: result.results }, 200);
};

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<CreateVehiclePayload>;
  try {
    body = (await context.request.json()) as Partial<CreateVehiclePayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const flatRate = typeof body.flat_rate === 'number' ? Math.trunc(body.flat_rate) : Number.NaN;
  const shortcutKey = typeof body.shortcut_key === 'string' ? body.shortcut_key.trim() : '';
  const isActive = body.is_active === 0 ? 0 : 1;

  if (!name) {
    return errorResponse('Nama jenis kendaraan wajib diisi.', 400);
  }
  if (!Number.isFinite(flatRate) || flatRate < 0) {
    return errorResponse('Tarif flat harus berupa angka >= 0.', 400);
  }
  if (!shortcutKey || shortcutKey.length > 4) {
    return errorResponse('Shortcut keyboard wajib diisi (maks 4 karakter).', 400);
  }

  const inserted = await context.env.DB.prepare(
    'INSERT INTO vehicle_types (name, flat_rate, shortcut_key, is_active) VALUES (?, ?, ?, ?) RETURNING id, name, flat_rate, shortcut_key, is_active'
  )
    .bind(name, flatRate, shortcutKey, isActive)
    .first<VehicleType>();

  if (!inserted) {
    return errorResponse('Gagal menambahkan jenis kendaraan.', 500);
  }

  return jsonResponse({ vehicle: inserted }, 201);
};
